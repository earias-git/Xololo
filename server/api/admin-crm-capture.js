// XOLOLO 2026-12-11 — Xololo CRM PR B — captado-por en OPS Users 360.
//
// GET /api/admin/users/:id/crm-capture
//
// Dado un sellerUserId (Sharetribe user), responde:
//   { captured: bool, tickets: [{ id, folio, consultant: {userId, name, email},
//     convertedAt, source }] }
//
// La resolución va por email: el admin SDK trae user.email, y después
// escaneamos contact/by-email/<hash>/ filtrando convertedToSellerId ===
// id. Así no necesitamos un índice adicional por sellerId.

const { getIntegrationSdk } = require('../api-util/integrationSdk');
const {
  listTicketsByRequesterEmail,
  getTicketById,
} = require('../api-util/contactStorage');
const { getConsultant } = require('../api-util/consultantsStorage');

const getCrmCapture = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });

    const isdk = getIntegrationSdk();
    if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });

    // Fetch user email via Integration SDK (admin trusted).
    let email = null;
    try {
      const resp = await isdk.users.show({ id });
      email = resp.data?.data?.attributes?.email || null;
    } catch (e) {
      if (e.status === 404) return res.status(404).json({ error: 'user_not_found' });
      throw e;
    }
    if (!email) return res.json({ ok: true, captured: false, tickets: [] });

    const priors = await listTicketsByRequesterEmail(email);
    const matching = priors.filter(p => p.id && true); // alias objects
    const tickets = [];
    for (const alias of matching) {
      const full = await getTicketById(alias.id);
      if (!full) continue;
      if (full.convertedToSellerId !== id) continue;
      const consultantUserId = full.assignedTo?.userId;
      let consultant = null;
      if (consultantUserId) {
        try {
          consultant = await getConsultant(consultantUserId);
        } catch (_) {
          consultant = null;
        }
      }
      tickets.push({
        id: full.id,
        folio: (full.id || '').slice(0, 8).toUpperCase(),
        consultant: consultant
          ? {
              userId: consultant.userId,
              name: consultant.displayName || null,
              email: consultant.email || null,
            }
          : full.assignedTo
          ? {
              userId: full.assignedTo.userId,
              name: full.assignedTo.name || null,
              email: full.assignedTo.email || null,
            }
          : null,
        convertedAt: full.convertedAt || null,
        createdAt: full.createdAt || null,
        source: full.source || null,
      });
    }

    tickets.sort((a, b) => new Date(b.convertedAt || 0) - new Date(a.convertedAt || 0));
    return res.json({ ok: true, captured: tickets.length > 0, tickets });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-crm-capture]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  getCrmCapture,
};
