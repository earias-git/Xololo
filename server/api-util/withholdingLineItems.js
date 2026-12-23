// XOLOLO 2026-12-23 — Retención ISR/IVA de plataforma en el pedido.
//
// Sharetribe deposita al Negocio (Stripe Connect, acción
// stripe-create-payout) el total del lado "provider" de las partidas
// cuando el pedido pasa a recibido: código de 6 dígitos o aviso de la
// paquetería + encuesta respondida o 48 h sin respuesta (afirmativa
// ficta). También la cola de pago manual usa ese mismo payoutTotal.
// Para retener se agregan dos partidas negativas solo para el Negocio,
// igual que el cargo administrativo y el 3.6% + IVA de procesamiento:
// el depósito sale neto y Xololo conserva lo retenido para enterarlo.
//
//   line-item/xololo-isr-withholding   — LISR 113-A + LIF 2027 Art. 25-VI
//   line-item/xololo-iva-withholding   — LIVA 18-J + LIF 2027 Art. 25-IX
//
// Las tasas NO viven aquí: se usa el motor LOCKED de la vista previa
// (src/util/xololoPayout.js#computePayoutBreakdown, ADR-011) y la
// derivación de persona por régimen (ADR-010), para que el depósito
// descuente exactamente lo que el Negocio ve. Antes de tocar este
// archivo leer el skill retenciones-sat-2027.
//
// Interruptores (default apagados, ADR-011 / skill regla 5):
//   XOLOLO_APPLY_WITHHOLDINGS=true    — retener en pedidos nuevos. Solo se
//                                       enciende con Xololo inscrita como
//                                       plataforma tecnológica ante el SAT.
//   XOLOLO_WITHHOLD_IVA_FROM_PM=true  — IVA a personas morales, solo con
//                                       opinión fiscalista escrita.
//
// Base: lo que el Negocio factura al Cliente por la venta (productos,
// envío, seguro, recolección, menos descuento), concepto por concepto con
// su IVA. Los cargos de Xololo (3.6% + IVA, $14 + IVA, comisión) NO
// reducen la base (LISR 113-A: ingreso total sin IVA). A confirmar con el
// fiscalista que el envío forme parte de la base.

const sharetribeSdk = require('sharetribe-flex-sdk');

const {
  computePayoutBreakdown,
  IVA_MODES,
  PERSON_TYPES,
  TAX_ACTIVITIES,
} = require('../../src/util/xololoPayout');
const { buildReceiptItems } = require('./orderReceipts');

const { Money } = sharetribeSdk.types;

const LINE_ITEM_ISR_WITHHOLDING = 'line-item/xololo-isr-withholding';
const LINE_ITEM_IVA_WITHHOLDING = 'line-item/xololo-iva-withholding';
const WITHHOLDING_KEY = 'xololoWithholding';

const isWithholdingEnabled = () => process.env.XOLOLO_APPLY_WITHHOLDINGS === 'true';
const withholdIvaFromPM = () => process.env.XOLOLO_WITHHOLD_IVA_FROM_PM === 'true';

const RFC_REGEX = /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/;

// Espejo de src/util/xololoRegimenFiscal.js#getEffectivePersonType
// (ADR-010; ese archivo importa sin extensión y Node no lo carga desde
// el servidor). La prueba de paridad compara ambos.
const MORAL_REGIMENES = new Set(['601', '603']);
const PHYSICAL_BUSINESS_REGIMENES = new Set(['612', '621', '626']);
const INDIVIDUAL_REGIMENES = new Set(['616']);

const getEffectivePersonType = ({ sellerMode, regimenFiscal } = {}) => {
  if (sellerMode === 'casual_reseller') return PERSON_TYPES.INDIVIDUAL;
  if (!regimenFiscal) return PERSON_TYPES.PHYSICAL_BUSINESS;
  if (MORAL_REGIMENES.has(regimenFiscal)) return PERSON_TYPES.MORAL;
  if (PHYSICAL_BUSINESS_REGIMENES.has(regimenFiscal)) return PERSON_TYPES.PHYSICAL_BUSINESS;
  if (INDIVIDUAL_REGIMENES.has(regimenFiscal)) return PERSON_TYPES.INDIVIDUAL;
  return PERSON_TYPES.PHYSICAL_BUSINESS;
};

/**
 * Perfil fiscal del Negocio para el motor. Manda el régimen (ADR-010):
 * primero el de la Constancia leída por el PAC, luego el declarado.
 * casual_reseller siempre es particular (su modo manda).
 */
const resolveSellerProfile = user => {
  const profile = user?.attributes?.profile || {};
  const sellerMode = profile.publicData?.sellerMode || 'store';
  const billing = profile.metadata?.xololoBilling || {};
  const tax = profile.protectedData?.xololoTaxProfile || {};
  const regimenFiscal = String(billing.csf?.regimenFiscal || tax.regimenFiscal || '') || null;
  const rfc = String(billing.csf?.rfc || (tax.hasRfc ? tax.rfc : '') || '')
    .trim()
    .toUpperCase();
  return {
    sellerMode,
    regimenFiscal,
    personType: getEffectivePersonType({ sellerMode, regimenFiscal }),
    hasRfc: RFC_REGEX.test(rfc),
    rfc: rfc || null,
  };
};

const ivaModeOf = taxes => {
  const iva = (taxes || []).find(t => t.type === 'IVA');
  if (!iva || iva.factor === 'Exento') return IVA_MODES.EXENTO;
  if (iva.rate === 0.08) return IVA_MODES.FRONTERA;
  if (iva.rate === 0) return IVA_MODES.TASA_CERO;
  return IVA_MODES.GRAVADO;
};

// Actividad para la tasa ISR de PF (113-A): transporte 2.1%, hospedaje
// 4%, el resto enajenación. Solo con clasificación aprobada por OPS.
const activityOf = listing => {
  const tc = listing?.attributes?.publicData?.taxClassification;
  if (tc?.reviewStatus !== 'approved') return TAX_ACTIVITIES.ENAJENACION_SERVICIOS;
  if (tc.code === 'actividad_transporte') return TAX_ACTIVITIES.TRANSPORTE_ENTREGA;
  if (tc.code === 'actividad_hospedaje') return TAX_ACTIVITIES.HOSPEDAJE;
  return TAX_ACTIVITIES.ENAJENACION_SERVICIOS;
};

// Tipo de servicio del complemento de plataformas (Gigstack: 01
// transporte, 03 hospedaje, 04 otros — incluye enajenación de bienes).
const SERVICE_TYPE_BY_ACTIVITY = {
  [TAX_ACTIVITIES.TRANSPORTE_ENTREGA]: '01',
  [TAX_ACTIVITIES.HOSPEDAJE]: '03',
  [TAX_ACTIVITIES.ENAJENACION_SERVICIOS]: '04',
};

/**
 * Conceptos del pedido (pesos, IVA incluido) → retenciones en centavos,
 * concepto por concepto con el motor de la vista previa, y agrupadas por
 * tasa de IVA para el CFDI de Retenciones.
 */
const computeWithholdings = ({
  items,
  sellerProfile,
  taxActivity = TAX_ACTIVITIES.ENAJENACION_SERVICIOS,
  ivaFromPM = withholdIvaFromPM(),
}) => {
  const totals = { isrSubunits: 0, ivaSubunits: 0, buckets: [] };
  const byMode = new Map();
  const isCasual = sellerProfile.sellerMode === 'casual_reseller';
  for (const item of items) {
    const gross = Math.round(Number(item.unitPrice) * Number(item.quantity) * 100);
    if (!(gross > 0)) continue;
    const ivaMode = isCasual ? IVA_MODES.EXENTO : ivaModeOf(item.taxes);
    const b = computePayoutBreakdown({
      priceSubunits: gross,
      ivaMode,
      taxActivity,
      personType: sellerProfile.personType,
      hasRfc: sellerProfile.hasRfc,
      applyWithholdings: true,
      withholdIvaFromPM: ivaFromPM,
      sellerMode: sellerProfile.sellerMode,
    });
    totals.isrSubunits += b.retIsrSubunits;
    totals.ivaSubunits += b.retIvaSubunits;
    const bucket = byMode.get(ivaMode) || {
      ivaMode,
      baseSubunits: 0,
      ivaChargedSubunits: 0,
      isrSubunits: 0,
      ivaRetainedSubunits: 0,
      isrPct: b.retIsrPct,
      ivaPct: b.retIvaPct,
    };
    bucket.baseSubunits += b.subtotalSubunits;
    bucket.ivaChargedSubunits += b.ivaSubunits;
    bucket.isrSubunits += b.retIsrSubunits;
    bucket.ivaRetainedSubunits += b.retIvaSubunits;
    byMode.set(ivaMode, bucket);
  }
  totals.buckets = [...byMode.values()];
  return totals;
};

const withholdingLineItems = (totals, currency) =>
  [
    [LINE_ITEM_ISR_WITHHOLDING, totals.isrSubunits],
    [LINE_ITEM_IVA_WITHHOLDING, totals.ivaSubunits],
  ]
    .filter(([, amount]) => amount > 0)
    .map(([code, amount]) => ({
      code,
      unitPrice: new Money(amount, currency),
      quantity: -1,
      includeFor: ['provider'],
    }));

/**
 * Agrega las partidas de retención a las del pedido y devuelve la foto
 * del cálculo (se guarda en la metadata del pedido después del alta).
 * Con el interruptor apagado no cambia nada. Si el interruptor está
 * encendido y no se puede calcular, falla: no se vende sin retener.
 */
const appendWithholdingLineItems = async ({
  isdk,
  lineItems,
  listing,
  additionalListings = [],
  currency,
}) => {
  if (!isWithholdingEnabled()) return { lineItems, snapshot: null };
  const providerId = listing?.relationships?.author?.data?.id?.uuid;
  if (!isdk || !providerId) throw new Error('withholding_provider_unavailable');
  const provider = (await isdk.users.show({ id: providerId })).data.data;
  const sellerProfile = resolveSellerProfile(provider);
  const listingsById = {};
  additionalListings.forEach(l => {
    if (l?.id?.uuid) listingsById[l.id.uuid] = l;
  });
  const items = buildReceiptItems({
    lineItems,
    primaryListing: listing,
    cartItems: additionalListings.map(l => ({ listingId: l.id.uuid, title: l.attributes?.title })),
    listingsById,
    sellerRegimen: sellerProfile.regimenFiscal,
  });
  const taxActivity = activityOf(listing);
  const totals = computeWithholdings({ items, sellerProfile, taxActivity });
  const snapshot = {
    isrSubunits: totals.isrSubunits,
    ivaSubunits: totals.ivaSubunits,
    buckets: totals.buckets,
    personType: sellerProfile.personType,
    sellerMode: sellerProfile.sellerMode,
    hasRfc: sellerProfile.hasRfc,
    regimenFiscal: sellerProfile.regimenFiscal,
    taxActivity,
    serviceType: SERVICE_TYPE_BY_ACTIVITY[taxActivity],
    withholdIvaFromPM: withholdIvaFromPM(),
    computedAt: new Date().toISOString(),
  };
  return {
    lineItems: [...lineItems, ...withholdingLineItems(totals, currency)],
    snapshot,
  };
};

/** Guarda la foto en el pedido (auditoría + CFDI mensual). No bloquea. */
const saveWithholdingSnapshot = async ({ isdk, txId, snapshot }) => {
  if (!isdk || !txId || !snapshot) return;
  try {
    await isdk.transactions.updateMetadata({ id: txId, metadata: { [WITHHOLDING_KEY]: snapshot } });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[withholding] no se guardó la foto', txId, e?.message);
  }
};

/** Montos efectivamente retenidos en un pedido (de sus partidas). */
const withheldFromLineItems = lineItems => {
  const sum = code =>
    (lineItems || [])
      .filter(li => li.code === code && !li.reversal)
      .reduce(
        (acc, li) => acc + Math.abs(Number(li.lineTotal?.amount ?? li.unitPrice?.amount ?? 0)),
        0
      );
  return {
    isrSubunits: sum(LINE_ITEM_ISR_WITHHOLDING),
    ivaSubunits: sum(LINE_ITEM_IVA_WITHHOLDING),
  };
};

module.exports = {
  LINE_ITEM_ISR_WITHHOLDING,
  LINE_ITEM_IVA_WITHHOLDING,
  WITHHOLDING_KEY,
  SERVICE_TYPE_BY_ACTIVITY,
  isWithholdingEnabled,
  getEffectivePersonType,
  resolveSellerProfile,
  activityOf,
  computeWithholdings,
  withholdingLineItems,
  appendWithholdingLineItems,
  saveWithholdingSnapshot,
  withheldFromLineItems,
};
