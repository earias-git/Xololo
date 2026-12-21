// XOLOLO ADR-013 PR E — Endpoints OPS para transferir carteras (seller
// cambia de consultor) con razón obligatoria.
//
//   POST /api/admin/portfolio/transfer
//     body: { sellerUserId, toConsultantUserId | null, reason, subreason?, note? }
//     - toConsultantUserId=null → unassign (seller sin consultor).
//     - reason obligatoria (enum LOCKED).
//     - bad_rating requiere subreason.
//     - bad_rating + subreason=other requiere note.
//
//   GET  /api/admin/portfolio/history/seller/:sellerUserId
//   GET  /api/admin/portfolio/history/consultant/:userId  (recibidos + cedidos)
//   GET  /api/admin/portfolio/reasons  — enum para construir dropdowns UI
//
// Reglas canónicas de pago cuando cambia consultor (ADR-013 §5):
//   Comisiones ya pagadas = quedan con el consultor que las cobró.
//   Próxima renovación    = va al nuevo.
// Esto lo honra naturalmente commissionsRecorder.js porque resuelve el
// CX en el momento de cada invoice.paid; aquí solo documentamos el flujo.

const {
  assignConsultant,
  removeConsultant,
} = require('../api-util/sellerConsultantAssignment');
const {
  recordTransfer,
  listBySeller,
  listByConsultant,
  REASONS,
  BAD_RATING_SUBREASONS,
  VALID_REASONS,
  VALID_SUBREASONS,
  normalizeReason,
} = require('../api-util/portfolioTransferHistory');
const {
  getConsultant,
} = require('../api-util/consultantsStorage');
const { getIntegrationSdk } = require('../api-util/integrationSdk');

const safeShowUser = async (isdk, userId) => {
  try {
    const r = await isdk.users.show({ id: userId });
    return r.data.data;
  } catch (_) {
    return null;
  }
};

const consultantSnapshotFromRecord = c =>
  c
    ? {
        userId: c.userId,
        displayName: c.displayName || c.email || c.userId,
        email: c.email || null,
        role: c.role || 'CX',
      }
    : null;

/**
 * POST /api/admin/portfolio/transfer
 */
const transfer = async (req, res) => {
  try {
    const body = req.body || {};
    const sellerUserId = String(body.sellerUserId || '').trim();
    const toConsultantUserId = body.toConsultantUserId
      ? String(body.toConsultantUserId).trim()
      : null;
    const reason = String(body.reason || '').trim();
    const subreason = body.subreason ? String(body.subreason).trim() : null;
    const note = body.note ? String(body.note).trim() : null;

    if (!sellerUserId) return res.status(400).json({ error: 'sellerUserId_required' });
    if (!reason) return res.status(400).json({ error: 'reason_required' });

    // Validación estricta de reason y subreason.
    try {
      normalizeReason({ reason, subreason, note });
    } catch (e) {
      return res.status(e.http || 400).json({ error: e.message });
    }

    const by = req.operator?.email || null;
    const isdk = getIntegrationSdk();
    const sellerUser = await safeShowUser(isdk, sellerUserId);
    const sellerSnapshot = sellerUser
      ? {
          displayName:
            sellerUser.attributes?.profile?.displayName ||
            sellerUser.attributes?.email ||
            sellerUserId,
          email: sellerUser.attributes?.email || null,
        }
      : null;

    if (!toConsultantUserId) {
      // Unassign.
      const r = await removeConsultant({ sellerUserId, by, reason, note });
      return res.json({ ok: true, ...r });
    }

    // Asignar nuevo consultor (reemplaza previo si existe).
    const consultant = await getConsultant(toConsultantUserId);
    if (!consultant) {
      return res.status(404).json({ error: 'consultant_not_found' });
    }
    if (consultant.isActive === false || consultant.status === 'resigned') {
      return res.status(400).json({ error: 'consultant_inactive' });
    }

    const result = await assignConsultant({
      sellerUserId,
      consultantUserId: toConsultantUserId,
      consultantSnapshot: consultantSnapshotFromRecord(consultant),
      sellerSnapshot,
      assignmentType: 'manual',
      by,
      reason,
      subreason,
      note,
    });
    return res.json({ ok: true, assignment: result });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-portfolio-transfer.transfer]', e?.message);
    return res.status(500).json({ error: e?.message || 'server_error' });
  }
};

const historyBySeller = async (req, res) => {
  try {
    const { sellerUserId } = req.params;
    if (!sellerUserId) return res.status(400).json({ error: 'sellerUserId_required' });
    const items = await listBySeller(sellerUserId);
    return res.json({ ok: true, items });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-portfolio-transfer.historyBySeller]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const historyByConsultant = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const items = await listByConsultant(userId);
    return res.json({ ok: true, items });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-portfolio-transfer.historyByConsultant]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const listReasons = async (req, res) => {
  return res.json({
    ok: true,
    reasons: Array.from(VALID_REASONS),
    subreasons: {
      [REASONS.BAD_RATING]: Array.from(VALID_SUBREASONS),
    },
    labels: {
      reasons: {
        [REASONS.SELLER_REQUEST]: 'Solicitud del seller',
        [REASONS.SELLER_VOLUNTARY]: 'Voluntad del seller',
        [REASONS.CONSULTANT_RESIGNED]: 'Consultor salió de Xololo',
        [REASONS.BAD_RATING]: 'Mala calificación del seller',
        [REASONS.SUPER_ADMIN_OVERRIDE]: 'Determinación super admin',
        [REASONS.INITIAL_ASSIGNMENT]: 'Primera asignación',
        [REASONS.UNASSIGNMENT]: 'Se quitó el consultor',
      },
      subreasons: {
        [BAD_RATING_SUBREASONS.NO_REPLY_48H]: 'No contestó mensajes >48h',
        [BAD_RATING_SUBREASONS.INCORRECT_INFO]: 'Dio información fiscal/legal incorrecta',
        [BAD_RATING_SUBREASONS.DISRESPECTFUL]: 'Trato irrespetuoso',
        [BAD_RATING_SUBREASONS.MISSED_MEETING]: 'No asistió a cita agendada',
        [BAD_RATING_SUBREASONS.OFFERED_OFFPLATFORM]: 'Propuso cobrar fuera de Xololo',
        [BAD_RATING_SUBREASONS.OTHER]: 'Otro — requiere nota',
      },
    },
  });
};

module.exports = {
  transfer,
  historyBySeller,
  historyByConsultant,
  listReasons,
};
