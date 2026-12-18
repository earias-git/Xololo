// XOLOLO ADR-013 PR D — endpoints admin para pagar comisiones del ciclo.
//
// Todos gateados por adminAuth.requireOperator(). Endpoints:
//
//   GET  /api/admin/commissions/cycle?cycle=YYYY-MM-15
//        → { cycle, window, byConsultant: [...], entries: [...], totals }
//
//   POST /api/admin/commissions/mark-paid
//        body: { entryIds: [], paymentRef?, paidAt? }
//        → marca como paid, dispara autofactura Gigstack si aplica.
//
//   POST /api/admin/commissions/void
//        body: { entryIds: [], reason }
//        → marca como voided (para correcciones manuales OPS).

const {
  listByStatus,
  getEntry,
  writeEntry,
  markEntryPaid,
  aggregateHistoryByMonth,
} = require('../api-util/commissionEntriesStorage');
const {
  cycleWindow,
  filterEntriesForCycle,
  summarizeByConsultant,
  currentCycleId,
} = require('../api-util/commissionCycle');
const {
  getConsultant,
} = require('../api-util/consultantsStorage');
const {
  triggerAutofacturaForEntries,
} = require('../api-util/gigstackAutoinvoice');

const enrichRowsWithConsultantInfo = async rows => {
  const enriched = await Promise.all(
    rows.map(async row => {
      const c = await getConsultant(row.consultantUserId).catch(() => null);
      return {
        ...row,
        consultantDisplayName: c?.displayName || c?.email || row.consultantUserId,
        consultantEmail: c?.email || null,
        consultantRole: c?.role || 'CX',
      };
    })
  );
  return enriched;
};

const getCycle = async (req, res) => {
  try {
    const cycleId = String(req.query.cycle || '').trim() || currentCycleId();
    let windowRange;
    try {
      windowRange = cycleWindow(cycleId);
    } catch (e) {
      return res.status(400).json({ error: 'cycle_invalid' });
    }

    // Trae todo lo pending_payment (ventana típica <500 entries).
    // Filtramos al ciclo en memoria. Para ventanas grandes futuro:
    // índice by-cycle/{cycleId}/.
    const all = await listByStatus('pending_payment', { limit: 5000 });
    const entries = filterEntriesForCycle(all, cycleId);
    const rows = summarizeByConsultant(entries);
    const byConsultant = await enrichRowsWithConsultantInfo(rows);

    // Totales del ciclo (para el header).
    const totals = byConsultant.reduce(
      (acc, r) => {
        acc.consultantsCount += 1;
        acc.entriesCount += r.entriesCount;
        acc.grossCommissionSubunits += r.grossCommissionSubunits;
        acc.retentionIsrSubunits += r.retentionIsrSubunits;
        acc.retentionIvaSubunits += r.retentionIvaSubunits;
        acc.netPayableSubunits += r.netPayableSubunits;
        return acc;
      },
      {
        consultantsCount: 0,
        entriesCount: 0,
        grossCommissionSubunits: 0,
        retentionIsrSubunits: 0,
        retentionIvaSubunits: 0,
        netPayableSubunits: 0,
      }
    );

    return res.json({
      ok: true,
      cycle: cycleId,
      window: windowRange,
      byConsultant,
      entries,
      totals,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-commissions.getCycle]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const markPaid = async (req, res) => {
  try {
    const { entryIds, paymentRef, paidAt } = req.body || {};
    if (!Array.isArray(entryIds) || entryIds.length === 0) {
      return res.status(400).json({ error: 'entryIds_required' });
    }
    if (entryIds.length > 500) {
      return res.status(400).json({ error: 'too_many_entries' });
    }

    const paidWhen = paidAt || new Date().toISOString();
    const ref = paymentRef ? String(paymentRef).trim().slice(0, 300) : null;

    const updated = [];
    const failed = [];
    for (const id of entryIds) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const e = await markEntryPaid(id, { paidAt: paidWhen, paymentRef: ref });
        if (e) updated.push(e);
        else failed.push({ entryId: id, reason: 'not_found' });
      } catch (err) {
        failed.push({ entryId: id, reason: err?.message || 'error' });
      }
    }

    // Autofactura Gigstack (stub hoy). Hacer esto DESPUÉS de marcar
    // paid para que el worker real pueda releer del storage.
    const autoinvoice = await triggerAutofacturaForEntries(updated, {
      operatorEmail: req.operator?.email || null,
      paymentRef: ref,
    });

    return res.json({
      ok: true,
      updatedCount: updated.length,
      failedCount: failed.length,
      failed,
      autoinvoice,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-commissions.markPaid]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const voidEntries = async (req, res) => {
  try {
    const { entryIds, reason } = req.body || {};
    if (!Array.isArray(entryIds) || entryIds.length === 0) {
      return res.status(400).json({ error: 'entryIds_required' });
    }
    const voidReason = String(reason || '').trim().slice(0, 500) || 'ops_adjustment';
    const now = new Date().toISOString();

    let updatedCount = 0;
    const failed = [];
    for (const id of entryIds) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const existing = await getEntry(id);
        if (!existing) {
          failed.push({ entryId: id, reason: 'not_found' });
          continue;
        }
        // eslint-disable-next-line no-await-in-loop
        await writeEntry({
          ...existing,
          status: 'voided',
          voidedAt: now,
          voidReason,
          voidedBy: req.operator?.email || null,
        });
        updatedCount += 1;
      } catch (err) {
        failed.push({ entryId: id, reason: err?.message || 'error' });
      }
    }
    return res.json({ ok: true, updatedCount, failedCount: failed.length, failed });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-commissions.voidEntries]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

/**
 * Útil para OPS: ciclos recientes con total agregado (sidebar).
 */
const listRecentCycles = async (req, res) => {
  try {
    const paid = await listByStatus('paid', { limit: 2000 });
    const pending = await listByStatus('pending_payment', { limit: 2000 });
    const combined = [...paid, ...pending];
    const { months, totals } = aggregateHistoryByMonth(combined);
    return res.json({ ok: true, months, totals });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-commissions.listRecentCycles]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  getCycle,
  markPaid,
  voidEntries,
  listRecentCycles,
};
