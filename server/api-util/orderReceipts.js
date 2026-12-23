// XOLOLO 2026-12-23 — Autofactura del Cliente con el RFC del Negocio (PR 3).
//
// Al confirmarse el pago de un pedido se crea un "recibo" en el equipo
// Connect del Negocio. El Cliente abre su link, captura sus datos
// fiscales en el portal de Gigstack y se timbra el CFDI con el RFC del
// Negocio. Si no lo pide en el mes, entra a la factura global del Negocio.
//
// Persistencia: transaction.attributes.metadata.xololoCfdi
//   {
//     status: 'receipt_open' | 'stamped' | 'canceled'
//           | 'seller_not_ready' | 'not_applicable' | 'out_of_period',
//     issuerId, clientId, receiptId, receiptUrl, validUntil,
//     invoices: [uuid], stampedAt, updatedAt,
//     needsCreditNote,                 // true mientras falte la nota de crédito
//     creditNote: { status: 'issued' | 'failed' | 'not_needed',
//                   uuid, relatedUuid, attempts, error, issuedAt }
//   }
//
// Conceptos del CFDI (decisión a confirmar con el fiscalista):
//   - Productos/servicios del pedido (precio con IVA incluido, como en
//     todo Xololo) con el IVA de su anuncio: 16% por default o la
//     clasificación especial aprobada por OPS (gate #39).
//   - El Negocio factura al Cliente el 100% del carrito (decisión earias
//     2026-12-23): productos, envío de cualquier método (incluida la
//     paquetería Skydropx), seguro de envío y recolección con costo. La
//     guía y el seguro que Xololo le provee al Negocio se los factura
//     Xololo aparte (xololoIssuer.js).
//   - Forma de pago 31 "Intermediario pagos": el Cliente pagó a través
//     de la plataforma.
//   - Clave SAT genérica 01010101 mientras los anuncios no capturen la suya.

const { GigstackError } = require('./billing');

const CFDI_KEY = 'xololoCfdi';
const PAYMENT_FORM_INTERMEDIARY = '31';
const GENERIC_PRODUCT_KEY = '01010101';
const DELIVERY_PRODUCT_KEY = '78102203';
const CARGO_INSURANCE_PRODUCT_KEY = '84131504';

const TRANSITION_PAID = 'transition/confirm-payment';
const CANCEL_TRANSITIONS = new Set([
  'transition/cancel',
  'transition/auto-cancel',
  'transition/cancel-from-disputed',
  'transition/auto-cancel-from-disputed',
]);

const SALE_UNITS = {
  'line-item/item': { unitKey: 'H87', unitName: 'Pieza' },
  'line-item/day': { unitKey: 'E48', unitName: 'Unidad de servicio' },
  'line-item/night': { unitKey: 'E48', unitName: 'Unidad de servicio' },
  'line-item/hour': { unitKey: 'E48', unitName: 'Unidad de servicio' },
};

// Réplica server-side de src/util/xololoTaxClassification.js (ESM, no se
// puede require aquí). La prueba de paridad en orderReceipts.test.js
// falla si los catálogos se separan.
const IVA_BY_CLASSIFICATION = {
  exento_9_iv: 'exento',
  exento_9_iii: 'exento',
  tasa_cero_2a_i_a: '0%',
  tasa_cero_2a_i_b: '0%',
  tasa_cero_2a_i_d: '0%',
  tasa_cero_2a_i_f: '0%',
  tasa_cero_2a_i_i: '0%',
  tasa_cero_2a_i_j: '0%',
  exento_15_iv: 'exento',
  exento_15_xiv: 'exento',
  exento_15_xvi: 'exento',
  actividad_transporte: '16%',
  actividad_hospedaje: '16%',
};

// ADR-010: régimen empresarial invalida un Art. 9-IV aprobado antes.
const ENTERPRISE_REGIMENES = new Set(['601', '603', '612', '621', '626']);

const resolveListingIvaMode = (publicData, sellerRegimen) => {
  const tc = publicData?.taxClassification;
  if (!tc?.code || tc.reviewStatus !== 'approved') return '16%';
  const mode = IVA_BY_CLASSIFICATION[tc.code];
  if (!mode) return '16%';
  if (tc.code === 'exento_9_iv' && ENTERPRISE_REGIMENES.has(String(sellerRegimen || ''))) {
    return '16%';
  }
  return mode;
};

const ivaTaxes = mode => {
  if (mode === 'exento') return [{ type: 'IVA', rate: 0, factor: 'Exento', inclusive: true }];
  const rate = mode === '8%' ? 0.08 : mode === '0%' ? 0 : 0.16;
  return [{ type: 'IVA', rate, inclusive: true }];
};

const pesos = subunits => Math.round(Number(subunits || 0)) / 100;
const num = q => Number(q == null ? 0 : String(q));
const amountOf = money => (money && money.amount != null ? Number(money.amount) : 0);

const isForCustomer = li => !li.reversal && (li.includeFor || []).includes('customer');

/**
 * Partidas del pedido → conceptos del recibo (montos en pesos, IVA incluido).
 * cartItems: protectedData.xololoCart.items (mismo orden que las líneas
 * extra 'line-item/item' después de la principal).
 */
const buildReceiptItems = ({
  lineItems,
  primaryListing,
  cartItems = [],
  listingsById = {},
  sellerRegimen,
}) => {
  const lines = (lineItems || []).filter(isForCustomer);
  const items = [];
  let saleIndex = 0;

  lines.forEach(li => {
    const unit = SALE_UNITS[li.code];
    if (!unit) return;
    const cart = saleIndex === 0 ? null : cartItems[saleIndex - 1];
    const listing = saleIndex === 0 ? primaryListing : listingsById[cart?.listingId];
    saleIndex += 1;
    const title =
      (saleIndex === 1 ? primaryListing?.attributes?.title : cart?.title) ||
      listing?.attributes?.title ||
      'Producto';
    items.push({
      description: String(title).slice(0, 1000),
      quantity: num(li.quantity) || num(li.units) || 1,
      unitPrice: pesos(amountOf(li.unitPrice)),
      productKey: GENERIC_PRODUCT_KEY,
      unitKey: unit.unitKey,
      unitName: unit.unitName,
      taxes: ivaTaxes(resolveListingIvaMode(listing?.attributes?.publicData, sellerRegimen)),
    });
  });

  if (!items.length) return [];

  // Descuento de presupuesto: se descuenta del concepto principal.
  const discountSubunits = lines
    .filter(li => li.code === 'line-item/quote-discount')
    .reduce((acc, li) => acc + Math.abs(amountOf(li.lineTotal || li.unitPrice)), 0);
  if (discountSubunits > 0) {
    const first = items[0];
    const net = Math.max(0, first.unitPrice * first.quantity - pesos(discountSubunits));
    first.unitPrice = Math.round((net / first.quantity) * 100) / 100;
  }

  const addService = (description, subunits, productKey) =>
    items.push({
      description,
      quantity: 1,
      unitPrice: pesos(subunits),
      productKey,
      unitKey: 'E48',
      unitName: 'Unidad de servicio',
      taxes: ivaTaxes('16%'),
    });

  const SERVICE_LINES = {
    'line-item/shipping-fee': ['Envío', DELIVERY_PRODUCT_KEY],
    'line-item/pickup-fee': ['Recolección', DELIVERY_PRODUCT_KEY],
    'line-item/shipping-insurance': ['Seguro de envío', CARGO_INSURANCE_PRODUCT_KEY],
  };
  lines.forEach(li => {
    const service = SERVICE_LINES[li.code];
    if (service) addService(service[0], amountOf(li.lineTotal || li.unitPrice), service[1]);
  });

  return items.filter(it => it.unitPrice > 0);
};

const readCfdi = tx => tx?.attributes?.metadata?.[CFDI_KEY] || null;

const saveCfdi = async ({ isdk, txId, existing, patch }) => {
  const merged = { ...(existing || {}), ...patch, updatedAt: new Date().toISOString() };
  await isdk.transactions.updateMetadata({ id: txId, metadata: { [CFDI_KEY]: merged } });
  return merged;
};

const loadTx = async (isdk, txId) => {
  const resp = await isdk.transactions.show({
    id: txId,
    include: ['provider', 'customer', 'listing'],
  });
  const tx = resp.data.data;
  const included = resp.data.included || [];
  const find = rel => {
    const ref = tx.relationships?.[rel]?.data;
    return ref ? included.find(i => i.id?.uuid === ref.id?.uuid && i.type === ref.type) : null;
  };
  return { tx, provider: find('provider'), customer: find('customer'), listing: find('listing') };
};

const paidAt = tx => {
  const t = (tx.attributes?.transitions || []).find(x => x.transition === TRANSITION_PAID);
  return t ? new Date(t.createdAt) : null;
};
const isPaid = tx => !!paidAt(tx);

// Mes calendario en CDMX ("2026-12"). Un pedido pagado en un mes anterior
// ya entró a la factura global de ese mes: no se le crea recibo.
const mxMonth = date =>
  new Date(date).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' }).slice(0, 7);
const isCanceled = tx => CANCEL_TRANSITIONS.has(tx.attributes?.lastTransition);

const sellerEligibility = provider => {
  const profile = provider?.attributes?.profile || {};
  if (profile.publicData?.sellerMode === 'casual_reseller') return { status: 'not_applicable' };
  const issuer = profile.metadata?.xololoBilling?.issuer;
  if (!issuer?.id || !issuer.satReady) return { status: 'seller_not_ready' };
  return {
    status: 'ok',
    issuerId: issuer.id,
    regimen: profile.metadata?.xololoBilling?.csf?.regimenFiscal || null,
  };
};

const FINAL_STATUSES = new Set(['stamped', 'canceled', 'out_of_period']);

// Conceptos del pedido (mismos para el recibo y para la nota de crédito).
const buildItemsForTx = async ({ isdk, tx, listing, sellerRegimen }) => {
  const protectedData = tx.attributes?.protectedData || {};
  const cartItems = protectedData.xololoCart?.items || [];
  const listingsById = {};
  await Promise.all(
    cartItems
      .filter(c => c.listingId)
      .map(async c => {
        try {
          const r = await isdk.listings.show({ id: c.listingId });
          listingsById[c.listingId] = r.data.data;
        } catch (e) {
          // Anuncio borrado: el concepto sale con IVA 16% por default.
        }
      })
  );
  return buildReceiptItems({
    lineItems: tx.attributes?.lineItems,
    primaryListing: listing,
    cartItems,
    listingsById,
    sellerRegimen,
  });
};

/**
 * Crea (una sola vez) el recibo de autofactura de un pedido pagado.
 * Idempotente: si ya hay recibo devuelve lo guardado.
 */
const ensureReceiptForTransaction = async ({ isdk, pac, txId, now = new Date() }) => {
  const { tx, provider, customer, listing } = await loadTx(isdk, txId);
  const existing = readCfdi(tx);
  if (existing?.receiptId || FINAL_STATUSES.has(existing?.status)) return existing;
  if (!isPaid(tx)) return { status: 'not_paid' };
  if (isCanceled(tx)) return { status: 'canceled' };
  if (mxMonth(paidAt(tx)) !== mxMonth(now)) {
    if (existing?.status === 'out_of_period') return existing;
    return saveCfdi({ isdk, txId, existing, patch: { status: 'out_of_period' } });
  }

  const elig = sellerEligibility(provider);
  if (elig.status !== 'ok') {
    if (existing?.status === elig.status) return existing;
    return saveCfdi({ isdk, txId, existing, patch: { status: elig.status } });
  }

  const items = await buildItemsForTx({ isdk, tx, listing, sellerRegimen: elig.regimen });
  if (!items.length) return saveCfdi({ isdk, txId, existing, patch: { status: 'not_applicable' } });

  const email = customer?.attributes?.email || null;
  const name = customer?.attributes?.profile?.displayName || 'Cliente Xololo';
  const client = await pac.upsertClient({
    issuerId: elig.issuerId,
    client: { name, email },
    matchOn: email ? 'email' : 'name',
  });

  let receipt;
  try {
    receipt = await pac.createReceipt({
      issuerId: elig.issuerId,
      clientId: client.id,
      items,
      paymentForm: PAYMENT_FORM_INTERMEDIARY,
      periodicity: 'month',
      idempotencyKey: `xololo-tx-${txId}`,
      metadata: { xololoTxId: txId },
    });
  } catch (e) {
    // Otra ejecución (hook o job) ya lo creó: devolvemos lo que haya guardado.
    if (e instanceof GigstackError && e.code === 'resource_conflict') {
      const again = readCfdi((await loadTx(isdk, txId)).tx);
      if (again?.receiptId) return again;
    }
    throw e;
  }

  return saveCfdi({
    isdk,
    txId,
    existing,
    patch: {
      status: 'receipt_open',
      issuerId: elig.issuerId,
      clientId: client.id,
      receiptId: receipt.id,
      receiptUrl: receipt.shortUrl || receipt.url,
      validUntil: receipt.validUntil || null,
      invoices: [],
    },
  });
};

/**
 * Nota de crédito (CFDI de egreso, relación 01) por el total del pedido
 * contra la factura con que se timbró — individual del Cliente o global
 * del mes. Se prefiere a cancelar la factura porque sirve en cualquier
 * mes, también para la global, y no requiere aceptación del receptor.
 * Idempotente: si ya se emitió no vuelve a timbrar.
 */
const issueCreditNoteForTransaction = async ({ isdk, pac, txId }) => {
  const { tx, provider, listing } = await loadTx(isdk, txId);
  const existing = readCfdi(tx);
  if (!existing || existing.status !== 'stamped') return { action: 'none' };
  if (existing.creditNote?.status === 'issued') return { action: 'already_issued' };

  const originalUuid = (existing.invoices || [])[0];
  const attempts = (existing.creditNote?.attempts || 0) + 1;
  const fail = async error => {
    await saveCfdi({
      isdk,
      txId,
      existing,
      patch: {
        needsCreditNote: true,
        creditNote: { status: 'failed', error, attempts, lastAttemptAt: new Date().toISOString() },
      },
    });
    return { action: 'failed', error };
  };
  if (!originalUuid) return fail('no_invoice_uuid');

  try {
    const original = await pac.getInvoice({ issuerId: existing.issuerId, uuid: originalUuid });
    if (original?.status === 'canceled') {
      await saveCfdi({
        isdk,
        txId,
        existing,
        patch: { needsCreditNote: false, creditNote: { status: 'not_needed', reason: 'canceled' } },
      });
      return { action: 'not_needed' };
    }
    const regimen = provider?.attributes?.profile?.metadata?.xololoBilling?.csf?.regimenFiscal;
    const items = await buildItemsForTx({ isdk, tx, listing, sellerRegimen: regimen });
    if (!items.length) return fail('no_items');
    const egress = await pac.createEgressInvoice({
      issuerId: existing.issuerId,
      clientId: original?.client?.id || existing.clientId,
      items,
      relatedUuids: [originalUuid],
      relationship: '01',
      paymentForm: original?.payment_form || PAYMENT_FORM_INTERMEDIARY,
      use: original?.global ? 'S01' : 'G02',
      idempotencyKey: `xololo-tx-${txId}-nc`,
      metadata: { xololoTxId: txId, xololoKind: 'refund' },
    });
    await saveCfdi({
      isdk,
      txId,
      existing,
      patch: {
        needsCreditNote: false,
        creditNote: {
          status: 'issued',
          uuid: egress.uuid,
          relatedUuid: originalUuid,
          attempts,
          issuedAt: new Date().toISOString(),
        },
      },
    });
    return { action: 'credit_note_issued', uuid: egress.uuid };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[orderReceipts] nota de crédito falló', txId, e?.code, e?.message);
    return fail(e?.code || 'pac_error');
  }
};

/**
 * Pedido cancelado (reembolso total): cierra el recibo si nadie facturó;
 * si el Cliente ya facturó (o el recibo entró a la global), emite la
 * nota de crédito.
 */
const handleTransactionCanceled = async ({ isdk, pac, txId }) => {
  const { tx } = await loadTx(isdk, txId);
  let existing = readCfdi(tx);
  if (!existing) return { action: 'none' };

  if (existing.status === 'receipt_open' && existing.receiptId) {
    // El webhook de timbrado pudo no haber llegado: confirmamos con el PAC.
    const receipt = await pac.getReceipt({
      issuerId: existing.issuerId,
      receiptId: existing.receiptId,
    });
    if (receipt?.status !== 'completed') {
      await pac.cancelReceipt({ issuerId: existing.issuerId, receiptId: existing.receiptId });
      await saveCfdi({ isdk, txId, existing, patch: { status: 'canceled' } });
      return { action: 'receipt_canceled' };
    }
    existing = await saveCfdi({
      isdk,
      txId,
      existing,
      patch: {
        status: 'stamped',
        invoices: receipt.invoices || [],
        stampedAt: new Date().toISOString(),
      },
    });
  }

  if (existing.status === 'stamped') {
    return issueCreditNoteForTransaction({ isdk, pac, txId });
  }
  return { action: 'none' };
};

/** Webhook `receipt.completed`: el Cliente ya timbró su CFDI. */
const markReceiptStamped = async ({ isdk, event }) => {
  const receipt = event?.object || {};
  const txId = receipt.metadata?.xololoTxId;
  if (!txId) return { updated: false, reason: 'no_tx' };
  const { tx } = await loadTx(isdk, txId);
  const existing = readCfdi(tx);
  if (!existing?.receiptId || existing.receiptId !== receipt.id) {
    return { updated: false, reason: 'receipt_mismatch' };
  }
  await saveCfdi({
    isdk,
    txId,
    existing,
    patch: {
      status: 'stamped',
      invoices: Array.isArray(receipt.invoices) ? receipt.invoices : existing.invoices || [],
      stampedAt: new Date().toISOString(),
    },
  });
  return { updated: true, txId };
};

// Lo que ven Cliente y Negocio en el pedido.
const toParticipantView = cfdi =>
  cfdi
    ? {
        status: cfdi.status,
        receiptUrl: cfdi.receiptUrl || null,
        validUntil: cfdi.validUntil || null,
        invoices: cfdi.invoices || [],
        needsCreditNote: !!cfdi.needsCreditNote,
        creditNoteIssued: cfdi.creditNote?.status === 'issued',
      }
    : null;

module.exports = {
  CFDI_KEY,
  TRANSITION_PAID,
  CANCEL_TRANSITIONS,
  IVA_BY_CLASSIFICATION,
  resolveListingIvaMode,
  buildReceiptItems,
  ensureReceiptForTransaction,
  handleTransactionCanceled,
  issueCreditNoteForTransaction,
  markReceiptStamped,
  toParticipantView,
};
