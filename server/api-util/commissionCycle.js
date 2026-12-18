// XOLOLO ADR-013 PR D — Ciclo quincenal de pago a consultores.
//
// Decisión earias 2026-12-17 §2: el pago se hace los días 15 y 30 de
// cada mes sobre lo cobrado. Cada ciclo tiene un ID canónico y un
// rango [start, end] de cobros (invoice.paid) que incluye.
//
// Convención de ciclo:
//   {YYYY}-{MM}-15  → cubre invoicePaidAt entre día 1 y 15 (inclusive) del mes.
//   {YYYY}-{MM}-30  → cubre invoicePaidAt entre día 16 y último día del mes.
//
// Un cobro del 2027-03-07 cae en ciclo '2027-03-15'.
// Un cobro del 2027-03-22 cae en ciclo '2027-03-30'.
//
// Si el mes termina el 28/29/31, el ciclo -30 se extiende hasta el
// último día real del mes.

const CYCLE_HALF_FIRST = '15';
const CYCLE_HALF_SECOND = '30';

const pad2 = n => String(n).padStart(2, '0');

const lastDayOfMonth = (year, month0) => {
  // month0 es 0..11. Devuelve el último día (28/29/30/31) UTC.
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
};

/**
 * Dado un ISO date del cobro (invoice.paid), devuelve el cycleId que
 * le corresponde.
 */
const cycleIdFor = iso => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const half = day <= 15 ? CYCLE_HALF_FIRST : CYCLE_HALF_SECOND;
  return `${y}-${pad2(m + 1)}-${half}`;
};

/**
 * Dado un cycleId, devuelve {start, end} ISO UTC con la ventana
 * [inclusive, inclusive] de invoicePaidAt. end se ajusta al último día
 * real del mes para el ciclo -30.
 */
const cycleWindow = cycleId => {
  if (!/^\d{4}-\d{2}-(15|30)$/.test(String(cycleId || ''))) {
    throw new Error('cycle_invalid');
  }
  const [yStr, mStr, halfStr] = cycleId.split('-');
  const y = Number(yStr);
  const month0 = Number(mStr) - 1;
  const half = halfStr;

  if (half === CYCLE_HALF_FIRST) {
    const start = new Date(Date.UTC(y, month0, 1, 0, 0, 0));
    const end = new Date(Date.UTC(y, month0, 15, 23, 59, 59, 999));
    return { start: start.toISOString(), end: end.toISOString() };
  }
  const lastDay = lastDayOfMonth(y, month0);
  const start = new Date(Date.UTC(y, month0, 16, 0, 0, 0));
  const end = new Date(Date.UTC(y, month0, lastDay, 23, 59, 59, 999));
  return { start: start.toISOString(), end: end.toISOString() };
};

/**
 * Filtra entries del storage al ciclo pedido. Acepta array y devuelve
 * sólo las cuya invoicePaidAtIso cae dentro de la ventana.
 */
const filterEntriesForCycle = (entries, cycleId) => {
  const { start, end } = cycleWindow(cycleId);
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  return entries.filter(e => {
    const when = e.invoicePaidAtIso || e.createdAt;
    if (!when) return false;
    const ms = new Date(when).getTime();
    if (!Number.isFinite(ms)) return false;
    return ms >= startMs && ms <= endMs;
  });
};

/**
 * Agrupa entries por consultor y suma importes. La UI OPS ve una fila
 * por consultor con totales de ciclo.
 */
const summarizeByConsultant = entries => {
  const by = new Map();
  for (const e of entries) {
    if (!by.has(e.consultantUserId)) {
      by.set(e.consultantUserId, {
        consultantUserId: e.consultantUserId,
        modoPago: e.modoPago || 'factura',
        autoInvoiceVia: e.autoInvoiceVia || null,
        tipoPersona: e.tipoPersona || null,
        entryIds: [],
        entriesCount: 0,
        grossCommissionSubunits: 0,
        baseSubunits: 0,
        ivaChargedSubunits: 0,
        retentionIsrSubunits: 0,
        retentionIvaSubunits: 0,
        netPayableSubunits: 0,
        refineLater: false,
        pendingCount: 0,
        paidCount: 0,
      });
    }
    const row = by.get(e.consultantUserId);
    row.entryIds.push(e.entryId);
    row.entriesCount += 1;
    row.grossCommissionSubunits += Number(e.grossCommissionSubunits) || 0;
    row.baseSubunits += Number(e.baseSubunits) || 0;
    row.ivaChargedSubunits += Number(e.ivaChargedSubunits) || 0;
    row.retentionIsrSubunits += Number(e.retentionIsrSubunits) || 0;
    row.retentionIvaSubunits += Number(e.retentionIvaSubunits) || 0;
    row.netPayableSubunits += Number(e.netPayableSubunits) || 0;
    if (e.refineLater) row.refineLater = true;
    if (e.status === 'pending_payment') row.pendingCount += 1;
    if (e.status === 'paid') row.paidCount += 1;
  }
  return [...by.values()].sort((a, b) => b.netPayableSubunits - a.netPayableSubunits);
};

/**
 * Devuelve el cycleId del ciclo actual (basado en "hoy") y el siguiente
 * para que la UI tenga defaults útiles.
 */
const currentCycleId = (now = new Date()) => {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const day = now.getUTCDate();
  const half = day <= 15 ? CYCLE_HALF_FIRST : CYCLE_HALF_SECOND;
  return `${y}-${pad2(m + 1)}-${half}`;
};

const nextCycleId = (cycleId = currentCycleId()) => {
  const [yStr, mStr, halfStr] = cycleId.split('-');
  const y = Number(yStr);
  const month0 = Number(mStr) - 1;
  if (halfStr === CYCLE_HALF_FIRST) {
    return `${y}-${pad2(month0 + 1)}-${CYCLE_HALF_SECOND}`;
  }
  const nextMonth = month0 + 1;
  const ny = nextMonth > 11 ? y + 1 : y;
  const nm = nextMonth > 11 ? 0 : nextMonth;
  return `${ny}-${pad2(nm + 1)}-${CYCLE_HALF_FIRST}`;
};

const prevCycleId = (cycleId = currentCycleId()) => {
  const [yStr, mStr, halfStr] = cycleId.split('-');
  const y = Number(yStr);
  const month0 = Number(mStr) - 1;
  if (halfStr === CYCLE_HALF_SECOND) {
    return `${y}-${pad2(month0 + 1)}-${CYCLE_HALF_FIRST}`;
  }
  const prevMonth = month0 - 1;
  const py = prevMonth < 0 ? y - 1 : y;
  const pm = prevMonth < 0 ? 11 : prevMonth;
  return `${py}-${pad2(pm + 1)}-${CYCLE_HALF_SECOND}`;
};

module.exports = {
  CYCLE_HALF_FIRST,
  CYCLE_HALF_SECOND,
  cycleIdFor,
  cycleWindow,
  filterEntriesForCycle,
  summarizeByConsultant,
  currentCycleId,
  nextCycleId,
  prevCycleId,
};
