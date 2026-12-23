// XOLOLO 2026-12-23 — CFDI de Retenciones mensual de Xololo a cada
// Negocio (clave 26, complemento Servicios de Plataformas Tecnológicas;
// LIVA 18-J-II-b, LISR 113-A, LIF 2027 Art. 25). ADR-011.
//
// Solo declara lo EFECTIVAMENTE retenido: las partidas
// line-item/xololo-{isr,iva}-withholding de pedidos cuyo depósito ya
// salió (el pedido pasó a recibido). El mes del CFDI es el mes del
// depósito, hora de CDMX. Xololo (cuenta maestra) es el emisor.
//
// Un CFDI por Negocio y mes, con un servicio por pedido y tasa de IVA.
// Cada pedido queda marcado con metadata.xololoRetentionCfdi para no
// declararlo dos veces; la clave de idempotencia incluye un hash de los
// pedidos. Negocio sin Constancia válida (sin receptor en el PAC) → no
// se emite, se avisa a OPS y se reintenta en la siguiente corrida.
//
// A confirmar con el fiscalista (pendiente): base del IVA retenido (se
// usa la base gravada sin IVA), forma de pago 04 para cobros con
// tarjeta vía Stripe, comisión de Xololo sin IVA por servicio, y el
// envío dentro de la base.

const crypto = require('crypto');

const { withheldFromLineItems, WITHHOLDING_KEY } = require('./withholdingLineItems');
const { mxMonth } = require('./xololoIssuer');

const RETENTION_CFDI_KEY = 'xololoRetentionCfdi';
const RETENTION_KEY_PLATFORMS = '26';
const PERIODICITY_MONTHLY = '04';
const PAYMENT_FORM_CARD = '04';
const SERVICE_TYPE_OTHER = '04';

// Transiciones con :action/stripe-create-payout (default-purchase).
const PAYOUT_TRANSITIONS = new Set([
  'transition/mark-received',
  'transition/mark-received-from-purchased',
  'transition/auto-mark-received',
  'transition/mark-received-from-disputed',
]);

// Cargos de Xololo al Negocio (IVA incluido en la partida).
const XOLOLO_FEE_CODES = new Set([
  'line-item/provider-commission',
  'line-item/xololo-service-fee',
  'line-item/xololo-casual-commission',
]);

const LOOKBACK_DAYS = 120;
const IVA_RATE_BY_MODE = { '16%': 0.16, '8%': 0.08, '0%': 0, exento: 0 };

const pesos = subunits => Math.round(Number(subunits || 0)) / 100;

const mxDay = date =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(date));

const payoutAt = tx => {
  const t = (tx.attributes?.transitions || []).find(x => PAYOUT_TRANSITIONS.has(x.transition));
  return t ? new Date(t.createdAt) : null;
};

const xololoFeesWithoutIva = tx =>
  Math.round(
    (tx.attributes?.lineItems || [])
      .filter(li => XOLOLO_FEE_CODES.has(li.code) && !li.reversal)
      .filter(li => (li.includeFor || []).includes('provider'))
      .reduce((acc, li) => acc + Math.abs(Number(li.lineTotal?.amount || 0)), 0) / 1.16
  );

// Bases del pedido: de la foto guardada tras el alta. Sin foto (falló el
// guardado) no se adivina la base: el pedido queda para OPS.
const bucketsOf = tx => tx.attributes?.metadata?.[WITHHOLDING_KEY]?.buckets || null;

/**
 * Pedidos depositados con retención y sin CFDI de Retenciones, en meses
 * ya cerrados, agrupados por Negocio y mes.
 */
const collectPendingRetentions = async ({ isdk, now = new Date() }) => {
  const currentMonth = mxMonth(now);
  const since = new Date(now).getTime() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const groups = new Map(); // `${sellerId}|${monthKey}` → entry
  const sellers = new Map();
  const missingSnapshot = [];
  for (let page = 1; page <= 50; page++) {
    const resp = await isdk.transactions.query({ page, perPage: 100, include: ['provider'] });
    const data = resp.data.data || [];
    (resp.data.included || [])
      .filter(i => i.type === 'user')
      .forEach(u => sellers.set(u.id.uuid, u));
    for (const tx of data) {
      if (tx.attributes?.metadata?.[RETENTION_CFDI_KEY]) continue;
      const paid = payoutAt(tx);
      if (!paid) continue;
      const monthKey = mxMonth(paid);
      if (monthKey >= currentMonth) continue;
      const withheld = withheldFromLineItems(tx.attributes?.lineItems);
      if (withheld.isrSubunits + withheld.ivaSubunits <= 0) continue;
      const sellerId = tx.relationships?.provider?.data?.id?.uuid;
      if (!sellerId) continue;
      const buckets = bucketsOf(tx);
      if (!buckets) {
        missingSnapshot.push(tx.id.uuid);
        continue;
      }
      const key = `${sellerId}|${monthKey}`;
      const entry = groups.get(key) || { sellerId, monthKey, txs: [] };
      entry.txs.push({
        txId: tx.id.uuid,
        serviceDate: mxDay(paid),
        withheld,
        buckets,
        serviceType: tx.attributes.metadata[WITHHOLDING_KEY].serviceType || SERVICE_TYPE_OTHER,
        feesSubunits: xololoFeesWithoutIva(tx),
      });
      groups.set(key, entry);
    }
    const oldest = data[data.length - 1]?.attributes?.createdAt;
    const totalPages = resp.data.meta?.totalPages || 1;
    if (page >= totalPages || (oldest && new Date(oldest).getTime() < since)) break;
  }
  return { groups, sellers, missingSnapshot };
};

const hashIds = ids =>
  crypto
    .createHash('sha256')
    .update([...ids].sort().join(','))
    .digest('hex')
    .slice(0, 16);

/**
 * Pedidos de un Negocio en un mes → cuerpo de POST /retentions.
 * Montos retenidos: los de las partidas (lo que salió del depósito).
 * Bases: las de la foto del cálculo.
 */
const buildRetentionPayload = ({ entry, clientId }) => {
  const [year, month] = entry.monthKey.split('-').map(Number);
  let base = 0;
  let exempt = 0;
  let ivaBase = 0;
  let isr = 0;
  let iva = 0;
  const services = [];
  entry.txs.forEach(t => {
    isr += t.withheld.isrSubunits;
    iva += t.withheld.ivaSubunits;
    t.buckets.forEach((b, i) => {
      base += b.baseSubunits;
      if (b.ivaMode === 'exento') exempt += b.baseSubunits;
      if (b.ivaRetainedSubunits > 0) ivaBase += b.baseSubunits;
      services.push({
        service_date: t.serviceDate,
        payment_form: PAYMENT_FORM_CARD,
        service_type: t.serviceType,
        price_without_tax: pesos(b.baseSubunits),
        tax_rate: IVA_RATE_BY_MODE[b.ivaMode] ?? 0.16,
        commission: i === 0 ? pesos(t.feesSubunits) : 0,
      });
    });
  });
  const taxes = [{ tax: 'ISR', base: pesos(base), amount: pesos(isr) }];
  if (iva > 0) taxes.push({ tax: 'IVA', base: pesos(ivaBase), amount: pesos(iva) });
  return {
    retention_key: RETENTION_KEY_PLATFORMS,
    period_start: month,
    period_end: month,
    period_year: year,
    client: { id: clientId },
    total_operation: pesos(base),
    total_exempt: pesos(exempt),
    taxes,
    platform_services: { periodicity: PERIODICITY_MONTHLY, services },
    idempotency_key: `xololo-ret-${entry.sellerId}-${entry.monthKey}-${hashIds(
      entry.txs.map(t => t.txId)
    )}`,
  };
};

const receptorClientId = seller => {
  const billing = seller?.attributes?.profile?.metadata?.xololoBilling || {};
  const valid =
    billing.clientId && !billing.efosBlocked && billing.validation?.fiscalStatus !== 'not_valid';
  return valid ? billing.clientId : null;
};

/**
 * Corrida de CFDI de Retenciones de los meses cerrados. Idempotente por
 * pedido. notifyOps({ blocked, missingSnapshot }) avisa lo que no salió.
 */
const runMonthlyRetentionCfdi = async ({ isdk, pac, now = new Date(), notifyOps }) => {
  const { groups, sellers, missingSnapshot } = await collectPendingRetentions({ isdk, now });
  const summary = { groups: groups.size, issued: 0, blocked: [], failed: 0, missingSnapshot };
  for (const entry of groups.values()) {
    try {
      const seller =
        sellers.get(entry.sellerId) || (await isdk.users.show({ id: entry.sellerId })).data.data;
      const clientId = receptorClientId(seller);
      if (!clientId) {
        summary.blocked.push({ sellerId: entry.sellerId, monthKey: entry.monthKey });
        continue;
      }
      const payload = buildRetentionPayload({ entry, clientId });
      const result = await pac.createRetention({ issuerId: null, payload });
      summary.issued += 1;
      const mark = {
        id: result.id || null,
        uuid: result.uuid || null,
        status: result.status || 'valid',
        monthKey: entry.monthKey,
        issuedAt: new Date().toISOString(),
      };
      for (const t of entry.txs) {
        await isdk.transactions.updateMetadata({
          id: t.txId,
          metadata: { [RETENTION_CFDI_KEY]: mark },
        });
      }
    } catch (e) {
      summary.failed += 1;
      // eslint-disable-next-line no-console
      console.warn('[xololoRetentions] CFDI de Retenciones falló', entry.sellerId, e?.message);
    }
  }
  if (notifyOps && (summary.blocked.length || missingSnapshot.length)) {
    try {
      await notifyOps({ blocked: summary.blocked, missingSnapshot });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[xololoRetentions] aviso a OPS falló', e?.message);
    }
  }
  return summary;
};

module.exports = {
  RETENTION_CFDI_KEY,
  PAYOUT_TRANSITIONS,
  payoutAt,
  xololoFeesWithoutIva,
  collectPendingRetentions,
  buildRetentionPayload,
  receptorClientId,
  runMonthlyRetentionCfdi,
};
