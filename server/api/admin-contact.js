// XOLOLO 2026-12-10 — Xololo CRM PR 2 endpoints admin para /ops/contact.
//
// Endpoints (todos gateados con adminAuth.requireOperator()):
//
//   GET  /api/admin/contact/open                 lista tickets abiertos
//   GET  /api/admin/contact/:id                  detalle de un ticket
//   POST /api/admin/contact/:id/close            cierra (reason opcional)
//
//   GET  /api/admin/consultants                  lista consultores
//   POST /api/admin/consultants/upsert           crea o actualiza
//                                                  Body: { userId, email,
//                                                    displayName, specialties,
//                                                    isActive, notes }
//   POST /api/admin/consultants/:userId/remove   borra el registro

const {
  getTicketById,
  listOpenTickets,
  markTicketClosed,
} = require('../api-util/contactStorage');
const {
  listConsultants,
  upsertConsultant,
  getConsultant,
  removeConsultant,
} = require('../api-util/consultantsStorage');

// ---------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------

const listOpen = async (req, res) => {
  try {
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 200);
    const continuationToken = req.query.cursor || undefined;
    const { items, nextContinuationToken } = await listOpenTickets({ limit, continuationToken });
    return res.json({
      ok: true,
      items,
      nextCursor: nextContinuationToken,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.listOpen]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const getDetail = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });
    return res.json({ ok: true, ticket });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.getDetail]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const closeTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });
    const reason = String(req.body?.reason || '').trim().slice(0, 500) || null;
    const by = req.operator?.email || 'ops';
    const updated = await markTicketClosed(ticket, { by, reason });
    return res.json({ ok: true, ticket: updated });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.closeTicket]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// Consultores
// ---------------------------------------------------------------------

const list = async (req, res) => {
  try {
    const onlyActive = req.query.active === 'true';
    const items = await listConsultants({ onlyActive });
    items.sort((a, b) => String(a.displayName || a.email || '').localeCompare(b.displayName || b.email || ''));
    return res.json({ ok: true, items });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.list consultants]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const upsert = async (req, res) => {
  try {
    const body = req.body || {};
    const userId = String(body.userId || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    if (!email) return res.status(400).json({ error: 'email_required' });

    const displayName = String(body.displayName || '').trim().slice(0, 120);
    const notes = String(body.notes || '').trim().slice(0, 1000) || null;
    const isActive = body.isActive !== false; // default true

    const specialties = {
      states: Array.isArray(body.specialties?.states)
        ? body.specialties.states.map(s => String(s).trim()).filter(Boolean).slice(0, 32)
        : [],
      communities: Array.isArray(body.specialties?.communities)
        ? body.specialties.communities.map(s => String(s).trim()).filter(Boolean).slice(0, 16)
        : [],
      topics: Array.isArray(body.specialties?.topics)
        ? body.specialties.topics.map(s => String(s).trim()).filter(Boolean).slice(0, 16)
        : [],
    };

    const saved = await upsertConsultant(
      { userId, email, displayName, notes, isActive, specialties },
      { operatorEmail: req.operator?.email || null }
    );
    return res.json({ ok: true, consultant: saved });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.upsert consultant]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const remove = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const existing = await getConsultant(userId);
    if (!existing) return res.status(404).json({ error: 'not_found' });
    await removeConsultant(userId);
    return res.json({ ok: true });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.remove consultant]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  listOpen,
  getDetail,
  closeTicket,
  consultants: { list, upsert, remove },
};
