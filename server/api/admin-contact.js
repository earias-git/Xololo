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
  markTicketResolved,
  updateTicket,
  linkProspectToSeller,
} = require('../api-util/contactStorage');
const {
  listConsultants,
  upsertConsultant,
  getConsultant,
  removeConsultant,
} = require('../api-util/consultantsStorage');
const { sendConvertedNotification } = require('../api-util/opsConsultorEmail');
const {
  chooseConsultantForTicket,
  buildAssignedTo,
} = require('../api-util/contactAssignment');
const { sendConsultantAssignedEmail } = require('../api-util/contactEmail');
const {
  getAvailability,
  putAvailability,
} = require('../api-util/schedulerStorage');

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

// XOLOLO 2026-12-10 — PR 3: asignación manual o re-ejecución del motor.
// Body { consultantUserId: '...' } → asigna manualmente a ese user.
// Body { runAuto: true }            → re-ejecuta las reglas del motor.
const assignTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });

    const body = req.body || {};
    const consultantUserId = String(body.consultantUserId || '').trim();
    const runAuto = body.runAuto === true;

    let consultant = null;
    let reason = 'manual';
    if (consultantUserId) {
      consultant = await getConsultant(consultantUserId);
      if (!consultant) return res.status(400).json({ error: 'consultant_not_found' });
      reason = 'manual';
    } else if (runAuto) {
      const r = await chooseConsultantForTicket(ticket);
      consultant = r.consultant;
      reason = r.reason;
      if (!consultant) return res.status(200).json({ ok: true, assignedTo: null, reason });
    } else {
      return res.status(400).json({ error: 'consultantUserId_or_runAuto_required' });
    }

    const assignedTo = buildAssignedTo({ consultant, reason });
    ticket.assignedTo = assignedTo;
    if (ticket.status === 'open') ticket.status = 'in_progress';
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: assignedTo.assignedAt,
      by: req.operator?.email || 'ops',
      type: consultantUserId ? 'manual_assigned' : 'auto_assigned',
      note: `rule=${reason}`,
    });
    await updateTicket(ticket);

    // Email al consultor nuevo; no bloquea la respuesta si Resend falla.
    let email = { ok: false, sent: false };
    try {
      email = await sendConsultantAssignedEmail({ ticket, consultant });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[admin-contact.assign email]', e?.message);
    }

    return res.json({ ok: true, ticket, assignedTo, reason, consultantEmail: !!email?.ok });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.assignTicket]', e?.message);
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

// XOLOLO 2026-12-15 — PR 16a: cerrar ticket con resolución + rating.
// Rating 1-5 estrellas del consultor sobre la interacción con el
// requester (sirve para pre-renovación: ratings altos = seller activo
// contento; bajos = risk). Notas internas opcionales. Idempotente — si
// ya estaba resuelto, sobreescribe el rating/notas y deja history.
const resolveTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });

    const rawRating = Number(req.body?.rating);
    const rating = Number.isFinite(rawRating) ? Math.round(rawRating) : null;
    if (rating === null || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'rating_invalid' });
    }
    const notes = String(req.body?.notes || '').trim().slice(0, 2000) || null;

    const by = req.operator?.email || 'ops';
    const now = new Date().toISOString();
    ticket.status = 'resolved';
    ticket.resolution = {
      rating,
      notes,
      resolvedAt: now,
      resolvedBy: by,
    };
    ticket.updatedAt = now;
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: now,
      by,
      type: 'resolved',
      note: `rating=${rating}${notes ? ` · ${notes.slice(0, 80)}` : ''}`,
    });
    const updated = await markTicketResolved(ticket, { by });
    return res.json({ ok: true, ticket: updated });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.resolveTicket]', e?.message);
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
    // PR 5: validación simple de Calendly. Si viene vacío, el storage lo
    // normaliza a null. Si viene con otro host, también → null (silencioso).
    const calendlyUrl = body.calendlyUrl === undefined ? undefined : String(body.calendlyUrl || '').trim();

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
      { userId, email, displayName, calendlyUrl, notes, isActive, specialties },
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

// ---------------------------------------------------------------------
// Link to seller (PR 9 — manual override)
// ---------------------------------------------------------------------

const linkUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const sellerUserId = String(req.body?.userId || '').trim();
    if (!sellerUserId) return res.status(400).json({ error: 'userId_required' });
    const ticket = await linkProspectToSeller(id, sellerUserId, {
      by: req.operator?.email || 'ops',
      note: `manual_link userId=${sellerUserId}`,
    });

    // XOLOLO 2026-12-11 — PR 10: avísale al consultor asignado. Fire-and-forget.
    if (ticket.assignedTo?.userId) {
      try {
        const consultant = await getConsultant(ticket.assignedTo.userId);
        if (consultant?.email) {
          await sendConvertedNotification({ ticket, consultant, mode: 'manual_admin' });
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[admin-contact.linkUser.notify]', e?.message);
      }
    }

    return res.json({ ok: true, ticket });
  } catch (e) {
    if (e?.message === 'ticket_not_found') {
      return res.status(404).json({ error: 'not_found' });
    }
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.linkUser]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// Availability (PR 6 — scheduler Xololo)
// ---------------------------------------------------------------------

const getAvailabilityHandler = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const existing = await getAvailability(userId);
    return res.json({ ok: true, availability: existing || null });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.getAvailability]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const putAvailabilityHandler = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const existing = await getConsultant(userId);
    if (!existing) return res.status(404).json({ error: 'consultant_not_found' });
    const saved = await putAvailability(userId, req.body || {});
    return res.json({ ok: true, availability: saved });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.putAvailability]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  listOpen,
  getDetail,
  closeTicket,
  resolveTicket,
  assignTicket,
  linkUser,
  consultants: { list, upsert, remove },
  availability: { get: getAvailabilityHandler, put: putAvailabilityHandler },
};
