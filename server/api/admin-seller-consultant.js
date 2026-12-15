// XOLOLO 2026-12-15 — Xololo CRM PR 16b — endpoints admin para asignación
// persistente seller → consultor.
//
//   GET    /api/admin/users/:userId/consultant           lee asignación actual
//   POST   /api/admin/users/:userId/consultant           asigna o cambia
//   DELETE /api/admin/users/:userId/consultant           quita
//   GET    /api/admin/consultants/:userId/portfolio      cartera del consultor
//   GET    /api/admin/contact/by-seller/:sellerUserId    tickets del seller
//                                                        (para 360 CRM)

const {
  getAssignedConsultant,
  assignConsultant,
  removeConsultant,
  listSellersByConsultant,
} = require('../api-util/sellerConsultantAssignment');
const { getConsultant, listConsultants } = require('../api-util/consultantsStorage');
const { listTicketsByRequesterEmail } = require('../api-util/contactStorage');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { toSellerSnapshot } = require('../api-util/contactSellerLookup');
const { sendSellerAssignedNotification } = require('../api-util/opsConsultorEmail');

// Snapshot "ligero" del seller para guardar en el índice R2 (sin
// datos sensibles ni pesados).
const sellerLight = async sellerUserId => {
  try {
    const isdk = getIntegrationSdk();
    if (!isdk) return null;
    const resp = await isdk.users.show({ id: sellerUserId });
    const snap = toSellerSnapshot(resp.data.data);
    if (!snap) return null;
    return {
      userId: snap.userId,
      displayName: snap.displayName,
      email:
        resp.data.data?.attributes?.email ||
        resp.data.data?.attributes?.profile?.privateData?.email ||
        null,
      sellerMode: snap.sellerMode,
      verified: snap.verified,
      subscription: snap.subscription,
    };
  } catch (_) {
    return null;
  }
};

const consultantLight = async consultantUserId => {
  try {
    const row = await getConsultant(consultantUserId);
    if (!row) return null;
    return {
      userId: row.userId,
      email: row.email,
      displayName: row.displayName,
    };
  } catch (_) {
    return null;
  }
};

// ---------------------------------------------------------------------
// GET /api/admin/users/:userId/consultant
// ---------------------------------------------------------------------
const getAssignment = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'user_id_required' });
    const assignment = await getAssignedConsultant(userId);
    if (!assignment || !assignment.userId) {
      return res.json({ ok: true, assigned: false, assignment: null, consultant: null });
    }
    const consultant = await consultantLight(assignment.userId);
    return res.json({
      ok: true,
      assigned: true,
      assignment,
      consultant,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.get]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// POST /api/admin/users/:userId/consultant  body { consultantUserId }
// ---------------------------------------------------------------------
const postAssignment = async (req, res) => {
  try {
    const { userId } = req.params;
    const consultantUserId = String(req.body?.consultantUserId || '').trim();
    if (!userId) return res.status(400).json({ error: 'user_id_required' });
    if (!consultantUserId) return res.status(400).json({ error: 'consultant_user_id_required' });

    const consultant = await getConsultant(consultantUserId);
    if (!consultant) return res.status(400).json({ error: 'consultant_not_found' });
    if (consultant.isActive === false) {
      return res.status(400).json({ error: 'consultant_inactive' });
    }

    const [consultantSnapshot, sellerSnapshot] = await Promise.all([
      consultantLight(consultantUserId),
      sellerLight(userId),
    ]);

    // Detecta si es cambio de consultor (reassign) o primera asignación,
    // para que el aviso al consultor diga lo correcto y no mandemos email
    // cuando se re-asigna al mismo (reassign_same).
    const prevAssignment = await getAssignedConsultant(userId);
    const prevConsultantId = prevAssignment?.userId || null;

    const by = req.operator?.email || 'super_admin';
    const meta = await assignConsultant({
      sellerUserId: userId,
      consultantUserId,
      consultantSnapshot,
      sellerSnapshot,
      assignmentType: 'manual',
      by,
    });

    // XOLOLO 2026-12-15 — PR 16b: notifica al consultor nuevo del seller
    // asignado. Solo si cambió el consultor (no en reassign_same). Falla
    // soft: si el envío revienta, la asignación ya quedó.
    let emailResult = null;
    if (prevConsultantId !== consultantUserId) {
      try {
        emailResult = await sendSellerAssignedNotification({
          consultant: consultant,
          seller: sellerSnapshot,
          assignedBy: by,
          previousConsultantId: prevConsultantId,
        });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[admin-seller-consultant.notify]', e?.message);
      }
    }

    return res.json({
      ok: true,
      assignment: meta,
      consultant: consultantSnapshot,
      emailSent: !!emailResult?.ok,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.post]', e?.message);
    return res.status(500).json({ error: 'server_error', detail: e?.message });
  }
};

// ---------------------------------------------------------------------
// DELETE /api/admin/users/:userId/consultant
// ---------------------------------------------------------------------
const deleteAssignment = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'user_id_required' });
    const by = req.operator?.email || 'super_admin';
    const result = await removeConsultant({ sellerUserId: userId, by });
    return res.json({ ok: true, ...result });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.delete]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/admin/consultants/:userId/portfolio
// ---------------------------------------------------------------------
// Cartera del consultor: todos los sellers con asignación explícita + los
// que convirtieron directo con él (convertedToSellerId). Combinamos
// fuentes y deduplicamos por userId.
const getPortfolio = async (req, res) => {
  try {
    const consultantUserId = req.params.userId;
    if (!consultantUserId) return res.status(400).json({ error: 'user_id_required' });
    const sellers = await listSellersByConsultant(consultantUserId);
    return res.json({ ok: true, items: sellers });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.portfolio]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/admin/contact/by-seller/:sellerUserId
// ---------------------------------------------------------------------
// Historial CRM del seller. Hoy indexamos tickets por email del
// requester y por sharetribe userId (si hay match). Tomamos el email
// del user y listamos; devolvemos los aliases ligeros ordenados por
// fecha. El UI puede leer el detalle completo con /api/admin/contact/:id.
const getHistoryBySeller = async (req, res) => {
  try {
    const sellerUserId = req.params.sellerUserId;
    if (!sellerUserId) return res.status(400).json({ error: 'seller_user_id_required' });

    const isdk = getIntegrationSdk();
    if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });
    const resp = await isdk.users.show({ id: sellerUserId });
    const email =
      resp.data.data?.attributes?.email ||
      resp.data.data?.attributes?.profile?.privateData?.email ||
      null;

    const items = email ? await listTicketsByRequesterEmail(email) : [];
    return res.json({ ok: true, items });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.historyBySeller]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/admin/consultants/active  (helper para dropdowns)
// ---------------------------------------------------------------------
const listActiveConsultants = async (req, res) => {
  try {
    const items = await listConsultants({ onlyActive: true });
    items.sort((a, b) =>
      String(a.displayName || a.email || '').localeCompare(b.displayName || b.email || '')
    );
    return res.json({
      ok: true,
      items: items.map(c => ({
        userId: c.userId,
        email: c.email,
        displayName: c.displayName,
      })),
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.listActive]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// POST /api/admin/consultants/weekly-digest/run
// ---------------------------------------------------------------------
// Dispara ad-hoc el batch del digest semanal (útil para testing sin
// esperar lunes 8am). Respeta la gate env CONSULTANT_WEEKLY_DIGEST_ENABLED
// solo si dry=false; con dry=true mandamos aunque esté apagado para
// probar el flujo.
const runWeeklyDigestNow = async (req, res) => {
  try {
    const dry = req.query.dry === 'true' || req.body?.dry === true;
    if (!dry && process.env.CONSULTANT_WEEKLY_DIGEST_ENABLED !== 'true') {
      return res.status(400).json({
        error: 'digest_disabled',
        hint: 'Set CONSULTANT_WEEKLY_DIGEST_ENABLED=true or pass dry=true to force run.',
      });
    }
    const job = require('../jobs/consultant-weekly-digest');
    const verbose = req.query.verbose === 'true' || req.body?.verbose === true;
    const result = await job.runBatch({ verbose });
    return res.json({ ok: true, result });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-seller-consultant.weeklyDigest]', e?.message);
    return res.status(500).json({ error: 'server_error', detail: e?.message });
  }
};

module.exports = {
  getAssignment,
  postAssignment,
  deleteAssignment,
  getPortfolio,
  getHistoryBySeller,
  listActiveConsultants,
  runWeeklyDigestNow,
};
