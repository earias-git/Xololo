// XOLOLO 2026-12-23 — Xololo como emisor de CFDI a sus Negocios (PR 5).
//
// Xololo solo le factura a los Negocios (decisión earias 2026-12-23):
//   1. Suscripción (y alta/onboarding) — un CFDI por cada cobro de Stripe.
//   2. Cargos por venta — un CFDI mensual por Negocio, el último día del
//      mes, con lo acumulado de sus pedidos pagados y no cancelados:
//        procesamiento de pago (3.6% + IVA), cargo administrativo
//        ($14 + IVA), comisión por venta (vendedor particular), guía de
//        paquetería (solo Skydropx) y seguro de envío.
// Emite la cuenta maestra de Xololo (sin issuerId). Montos en pesos con
// IVA 16% incluido, igual que en las partidas del pedido.
//
// Receptor:
//   - Negocio con Constancia leída y válida (PR 2, billing.clientId) →
//     CFDI de ingreso PUE directo a su RFC.
//   - Sin Constancia (p. ej. vendedor particular) → recibo de autofactura:
//     puede facturarse con sus datos y, si no, entra a la global del mes.
//
// Forma de pago (a confirmar con el fiscalista):
//   - Cargos por venta: 17 "Compensación" — Xololo los descuenta del
//     importe de la venta antes de depositar.
//   - Suscripción: 04 "Tarjeta de crédito" — se cobra a la tarjeta en Stripe.
//
// Marcas: cada pedido facturado lleva metadata.xololoFeeCfdi; si después
// se cancela se marca needsCreditNote para que OPS emita la nota.

const crypto = require('crypto');

const { GigstackError } = require('./billing');
const { TRANSITION_PAID, CANCEL_TRANSITIONS } = require('./orderReceipts');

const FEE_CFDI_KEY = 'xololoFeeCfdi';
const PAYMENT_FORM_COMPENSATION = '17';
const PAYMENT_FORM_CARD = '04';
const PLATFORM_PRODUCT_KEY = '81112106'; // Proveedores de servicios de aplicación

// Concepto por código de partida. `side`: de qué lado del pedido se lee
// (las comisiones son negativas del lado del Negocio; la guía y el seguro
// los paga el Cliente).
const FEE_CONCEPTS = {
  'line-item/provider-commission': {
    side: 'provider',
    description: 'Procesamiento de pago',
    productKey: '84121600',
  },
  'line-item/xololo-service-fee': {
    side: 'provider',
    description: 'Cargo administrativo por venta',
    productKey: PLATFORM_PRODUCT_KEY,
  },
  'line-item/xololo-casual-commission': {
    side: 'provider',
    description: 'Comisión por venta',
    productKey: '80141600',
  },
  'line-item/shipping-fee': {
    side: 'customer',
    onlyShippingMode: 'carrier',
    description: 'Guía de paquetería',
    productKey: '78102203',
  },
  'line-item/shipping-insurance': {
    side: 'customer',
    description: 'Seguro de envío',
    productKey: '84131504',
  },
};
const CONCEPT_ORDER = Object.keys(FEE_CONCEPTS);

// G03 solo para regímenes que lo admiten; el resto (p. ej. 616) va S01.
const G03_REGIMENES = new Set([
  '601',
  '603',
  '606',
  '612',
  '620',
  '621',
  '622',
  '623',
  '624',
  '625',
  '626',
]);

const pesos = subunits => Math.round(Number(subunits || 0)) / 100;
const amountOf = money => (money && money.amount != null ? Number(money.amount) : 0);

const mxDate = date =>
  new Date(date).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const mxMonth = date => mxDate(date).slice(0, 7);

const isLastDayOfMonthMx = now => {
  const tomorrow = new Date(new Date(now).getTime() + 24 * 60 * 60 * 1000);
  return mxMonth(tomorrow) !== mxMonth(now);
};

const ivaInclusive = () => [{ type: 'IVA', rate: 0.16, inclusive: true }];

/** Cargos de Xololo en un pedido → { código: subunits }. */
const collectTxFees = tx => {
  const mode = tx.attributes?.protectedData?.xololoShipping?.mode;
  const totals = {};
  (tx.attributes?.lineItems || []).forEach(li => {
    const concept = FEE_CONCEPTS[li.code];
    if (!concept || li.reversal) return;
    if (!(li.includeFor || []).includes(concept.side)) return;
    if (concept.onlyShippingMode && concept.onlyShippingMode !== mode) return;
    const amount = Math.abs(
      amountOf(li.lineTotal) || amountOf(li.unitPrice) * Number(li.quantity || 1)
    );
    if (amount > 0) totals[li.code] = (totals[li.code] || 0) + amount;
  });
  return totals;
};

/** { código: subunits } acumulados → conceptos del CFDI. */
const buildFeeItems = totals =>
  CONCEPT_ORDER.filter(code => totals[code] > 0).map(code => ({
    description: FEE_CONCEPTS[code].description,
    quantity: 1,
    unitPrice: pesos(totals[code]),
    productKey: FEE_CONCEPTS[code].productKey,
    unitKey: 'E48',
    unitName: 'Unidad de servicio',
    taxes: ivaInclusive(),
  }));

const sellerReceptor = seller => {
  const billing = seller?.attributes?.profile?.metadata?.xololoBilling || {};
  const valid =
    billing.clientId && !billing.efosBlocked && billing.validation?.fiscalStatus !== 'not_valid';
  if (!valid) return { kind: 'receipt' };
  const regimen = String(billing.csf?.regimenFiscal || '');
  return {
    kind: 'invoice',
    clientId: billing.clientId,
    use: G03_REGIMENES.has(regimen) ? 'G03' : 'S01',
  };
};

/**
 * Emite el CFDI (o recibo) de Xololo a un Negocio. idempotencyKey debe
 * cambiar si cambia el contenido, para no reutilizar un timbrado viejo.
 */
const issueToSeller = async ({ pac, seller, items, paymentForm, idempotencyKey, metadata }) => {
  const receptor = sellerReceptor(seller);
  if (receptor.kind === 'invoice') {
    const r = await pac.createIncomeInvoice({
      clientId: receptor.clientId,
      items,
      paymentForm,
      paymentMethod: 'PUE',
      use: receptor.use,
      idempotencyKey,
      metadata,
    });
    return { kind: 'invoice', uuid: r.uuid };
  }
  const profile = seller?.attributes?.profile || {};
  const email = seller?.attributes?.email || null;
  const client = await pac.upsertClient({
    client: {
      name: profile.displayName || 'Negocio Xololo',
      email,
      metadata: { xololoUserId: seller.id.uuid },
    },
    matchOn: email ? 'email' : 'name',
  });
  try {
    const r = await pac.createReceipt({
      clientId: client.id,
      items,
      paymentForm,
      periodicity: 'month',
      idempotencyKey,
      metadata,
    });
    return { kind: 'receipt', receiptId: r.id, receiptUrl: r.shortUrl || r.url };
  } catch (e) {
    if (e instanceof GigstackError && e.code === 'resource_conflict') {
      return { kind: 'receipt', receiptId: null, duplicate: true };
    }
    throw e;
  }
};

const paidAt = tx => {
  const t = (tx.attributes?.transitions || []).find(x => x.transition === TRANSITION_PAID);
  return t ? new Date(t.createdAt) : null;
};

const LOOKBACK_DAYS = 62;

// Pedidos pagados, no cancelados y aún sin CFDI de cargos (de este mes o
// rezagados del anterior), agrupados por Negocio.
const collectPendingBySeller = async ({ isdk, now }) => {
  const since = new Date(now).getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const bySeller = new Map();
  const sellers = new Map();
  for (let page = 1; page <= 50; page++) {
    const resp = await isdk.transactions.query({ page, perPage: 100, include: ['provider'] });
    const data = resp.data.data || [];
    (resp.data.included || [])
      .filter(i => i.type === 'user')
      .forEach(u => sellers.set(u.id.uuid, u));
    for (const tx of data) {
      const paid = paidAt(tx);
      if (!paid || paid.getTime() < since || paid.getTime() > new Date(now).getTime()) continue;
      if (CANCEL_TRANSITIONS.has(tx.attributes?.lastTransition)) continue;
      if (tx.attributes?.metadata?.[FEE_CFDI_KEY]) continue;
      const totals = collectTxFees(tx);
      if (!Object.keys(totals).length) continue;
      const sellerId = tx.relationships?.provider?.data?.id?.uuid;
      if (!sellerId) continue;
      const entry = bySeller.get(sellerId) || { txIds: [], totals: {} };
      entry.txIds.push(tx.id.uuid);
      Object.entries(totals).forEach(([code, v]) => {
        entry.totals[code] = (entry.totals[code] || 0) + v;
      });
      bySeller.set(sellerId, entry);
    }
    const oldest = data[data.length - 1]?.attributes?.createdAt;
    const totalPages = resp.data.meta?.totalPages || 1;
    if (page >= totalPages || (oldest && new Date(oldest).getTime() < since)) break;
  }
  return { bySeller, sellers };
};

const hashIds = ids =>
  crypto
    .createHash('sha256')
    .update([...ids].sort().join(','))
    .digest('hex')
    .slice(0, 16);

/** Corrida mensual de CFDI de cargos por venta. Idempotente por pedido. */
const runMonthlyFeeInvoicing = async ({ isdk, pac, now = new Date() }) => {
  const monthKey = mxMonth(now);
  const { bySeller, sellers } = await collectPendingBySeller({ isdk, now });
  const summary = { monthKey, sellers: 0, invoices: 0, receipts: 0, failed: 0 };
  for (const [sellerId, entry] of bySeller) {
    summary.sellers += 1;
    try {
      const seller = sellers.get(sellerId) || (await isdk.users.show({ id: sellerId })).data.data;
      const result = await issueToSeller({
        pac,
        seller,
        items: buildFeeItems(entry.totals),
        paymentForm: PAYMENT_FORM_COMPENSATION,
        idempotencyKey: `xololo-fees-${sellerId}-${monthKey}-${hashIds(entry.txIds)}`,
        metadata: { xololoSellerId: sellerId, xololoKind: 'sale_fees', monthKey },
      });
      summary[result.kind === 'invoice' ? 'invoices' : 'receipts'] += 1;
      const mark = {
        ...result,
        monthKey,
        issuedAt: new Date().toISOString(),
      };
      for (const txId of entry.txIds) {
        await isdk.transactions.updateMetadata({ id: txId, metadata: { [FEE_CFDI_KEY]: mark } });
      }
    } catch (e) {
      summary.failed += 1;
      // eslint-disable-next-line no-console
      console.warn('[xololoIssuer] CFDI de cargos falló', sellerId, e?.code, e?.message);
    }
  }
  return summary;
};

/** Pedido cancelado cuyos cargos ya facturó Xololo → OPS emite nota de crédito. */
const flagFeeCreditNoteOnCancel = async ({ isdk, txId }) => {
  const tx = (await isdk.transactions.show({ id: txId })).data.data;
  const fee = tx.attributes?.metadata?.[FEE_CFDI_KEY];
  if (!fee || fee.needsCreditNote) return { flagged: false };
  await isdk.transactions.updateMetadata({
    id: txId,
    metadata: { [FEE_CFDI_KEY]: { ...fee, needsCreditNote: true } },
  });
  return { flagged: true };
};

// Partidas de una factura de Stripe → conceptos. Si no cuadran con el
// total (descuentos a nivel factura) se emite un solo concepto por el total.
const buildSubscriptionItems = invoice => {
  const lines = (invoice?.lines?.data || []).filter(l => Number(l.amount) > 0);
  const total = Number(invoice?.total ?? invoice?.amount_paid ?? 0);
  const sum = lines.reduce((acc, l) => acc + Number(l.amount), 0);
  const describe = l => {
    const key = l.price?.lookup_key || '';
    if (/onboarding/i.test(key)) return 'Alta en Xololo (onboarding)';
    return l.description ? `Suscripción Xololo · ${l.description}` : 'Suscripción Xololo';
  };
  const concept = (description, subunits) => ({
    description: String(description).slice(0, 1000),
    quantity: 1,
    unitPrice: pesos(subunits),
    productKey: PLATFORM_PRODUCT_KEY,
    unitKey: 'E48',
    unitName: 'Unidad de servicio',
    taxes: ivaInclusive(),
  });
  if (!lines.length || sum !== total)
    return total > 0 ? [concept('Suscripción Xololo', total)] : [];
  return lines.map(l => concept(describe(l), l.amount));
};

/** CFDI de Xololo por un cobro de suscripción en Stripe. Idempotente por factura de Stripe. */
const issueSubscriptionCfdi = async ({ isdk, pac, sellerId, stripeInvoice }) => {
  const items = buildSubscriptionItems(stripeInvoice);
  if (!items.length) return { skipped: 'zero_total' };
  const seller = (await isdk.users.show({ id: sellerId })).data.data;
  return issueToSeller({
    pac,
    seller,
    items,
    paymentForm: PAYMENT_FORM_CARD,
    idempotencyKey: `xololo-sub-${stripeInvoice.id}`,
    metadata: {
      xololoSellerId: sellerId,
      xololoKind: 'subscription',
      stripeInvoiceId: stripeInvoice.id,
    },
  });
};

module.exports = {
  FEE_CFDI_KEY,
  FEE_CONCEPTS,
  collectTxFees,
  buildFeeItems,
  sellerReceptor,
  isLastDayOfMonthMx,
  mxMonth,
  runMonthlyFeeInvoicing,
  flagFeeCreditNoteOnCancel,
  buildSubscriptionItems,
  issueSubscriptionCfdi,
};
