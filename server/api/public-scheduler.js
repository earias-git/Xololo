// XOLOLO 2026-12-11 — Xololo CRM PR 6 — endpoints públicos del scheduler.
//
//   GET  /api/public/scheduler/:token               ← slots + info del ticket
//   POST /api/public/scheduler/:token/book          ← crea booking
//
// Son públicos (sin auth) — gatean por el token del ticket, que solo el
// prospecto conoce porque llegó al email del ack. No se expone el id de
// ticket, el email del prospecto, ni ninguna otra info del CRM.

const {
  getTicketByToken,
  updateTicket,
} = require('../api-util/contactStorage');
const { getConsultant } = require('../api-util/consultantsStorage');
const {
  getAvailability,
  hasAnyAvailability,
  createBooking,
  hasBookingAt,
} = require('../api-util/schedulerStorage');
const { generateFreeSlots, groupSlotsByDay } = require('../api-util/schedulerEngine');
const { sendBookingConfirmations } = require('../api-util/schedulerEmail');
const { isSellerProspectTopic } = require('../api-util/contactTopics');

// -------------------------------------------------------------------
// GET /api/public/scheduler/:token
// -------------------------------------------------------------------

const getSchedulerContext = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: 'token_required' });
    const ticket = await getTicketByToken(token);
    if (!ticket) return res.status(404).json({ error: 'not_found' });

    // Validaciones básicas:
    //   - topic seller-prospect (lista blanca PR 5)
    //   - ticket tiene consultor asignado
    //   - ticket no agendado previamente (booking confirmed)
    //   - ticket no cerrado
    const alreadyBooked = ticket.booking?.status === 'confirmed';
    if (ticket.status === 'closed') {
      return res.status(410).json({ error: 'ticket_closed' });
    }
    if (!isSellerProspectTopic(ticket.context?.topic)) {
      return res.status(403).json({ error: 'topic_not_eligible' });
    }
    const consultantUserId = ticket.assignedTo?.userId;
    if (!consultantUserId) {
      return res.json({
        ok: true,
        state: 'unassigned',
        prospect: { name: ticket.requester?.name || '' },
      });
    }

    const [consultant, availability] = await Promise.all([
      getConsultant(consultantUserId),
      getAvailability(consultantUserId),
    ]);
    if (!consultant || !consultant.isActive) {
      return res.json({ ok: true, state: 'consultant_unavailable' });
    }
    if (!hasAnyAvailability(availability)) {
      return res.json({ ok: true, state: 'no_availability' });
    }
    if (alreadyBooked) {
      return res.json({
        ok: true,
        state: 'already_booked',
        booking: {
          scheduledAtUtc: ticket.booking.scheduledAtUtc,
          timezone: ticket.booking.timezone,
          consultantName: ticket.booking.consultantName,
        },
      });
    }

    const { slots, timezone, durationMinutes, windowDays } = await generateFreeSlots(
      availability,
      consultantUserId
    );
    const days = groupSlotsByDay({ slots, timezone });

    return res.json({
      ok: true,
      state: 'ready',
      prospect: {
        name: ticket.requester?.name || '',
        email: ticket.requester?.email || '',
      },
      consultant: {
        displayName: consultant.displayName || null,
      },
      timezone,
      durationMinutes,
      windowDays,
      days,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[public-scheduler.getSchedulerContext]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// -------------------------------------------------------------------
// POST /api/public/scheduler/:token/book
// -------------------------------------------------------------------

const book = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: 'token_required' });
    const slotUtcIso = String(req.body?.slotUtcIso || '').trim();
    if (!slotUtcIso || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(slotUtcIso)) {
      return res.status(400).json({ error: 'slot_invalid' });
    }

    const ticket = await getTicketByToken(token);
    if (!ticket) return res.status(404).json({ error: 'not_found' });
    if (ticket.status === 'closed') return res.status(410).json({ error: 'ticket_closed' });
    if (!isSellerProspectTopic(ticket.context?.topic)) {
      return res.status(403).json({ error: 'topic_not_eligible' });
    }
    if (ticket.booking?.status === 'confirmed') {
      return res.status(409).json({ error: 'already_booked' });
    }
    const consultantUserId = ticket.assignedTo?.userId;
    if (!consultantUserId) return res.status(409).json({ error: 'no_consultant' });

    const [consultant, availability] = await Promise.all([
      getConsultant(consultantUserId),
      getAvailability(consultantUserId),
    ]);
    if (!consultant || !consultant.isActive) {
      return res.status(409).json({ error: 'consultant_unavailable' });
    }
    if (!hasAnyAvailability(availability)) {
      return res.status(409).json({ error: 'no_availability' });
    }

    // Re-genera slots y verifica que el slot elegido siga libre. Esto
    // protege contra: slot que en realidad estaba ocupado, slot que
    // cae fuera de las ventanas configuradas, double-click, etc.
    const { slots, timezone, durationMinutes } = await generateFreeSlots(
      availability,
      consultantUserId
    );
    const slot = slots.find(s => s.startUtcIso === slotUtcIso);
    if (!slot) return res.status(409).json({ error: 'slot_unavailable' });

    // Doble guardia por race: busca a ver si otro booking creó ese slot
    // justo antes (improbable con tráfico actual, defensa en profundidad).
    if (await hasBookingAt(consultantUserId, slotUtcIso)) {
      return res.status(409).json({ error: 'slot_unavailable' });
    }

    const booking = await createBooking({
      ticketId: ticket.id,
      consultantUserId,
      consultantEmail: consultant.email,
      consultantName: consultant.displayName || null,
      prospect: {
        name: ticket.requester?.name || null,
        email: ticket.requester?.email || null,
        phone: ticket.requester?.phone || null,
      },
      scheduledAtUtc: slotUtcIso,
      durationMinutes,
      timezone,
    });

    // Marca ticket con el booking y empuja al history.
    const now = new Date().toISOString();
    ticket.booking = {
      id: booking.id,
      status: 'confirmed',
      scheduledAtUtc: booking.scheduledAtUtc,
      durationMinutes: booking.durationMinutes,
      timezone: booking.timezone,
      consultantName: booking.consultantName,
      consultantEmail: booking.consultantEmail,
      createdAt: booking.createdAt,
    };
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: now,
      by: 'prospect',
      type: 'scheduler_booked',
      note: `slot=${slotUtcIso}`,
    });
    if (ticket.status === 'open') ticket.status = 'in_progress';
    try {
      await updateTicket(ticket);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.book updateTicket]', e?.message);
    }

    // Emails de confirmación con .ics en paralelo; si fallan no abortamos.
    let emails = { prospectEmail: false, consultantEmail: false };
    try {
      emails = await sendBookingConfirmations({ booking });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.book emails]', e?.message);
    }

    return res.status(201).json({
      ok: true,
      booking: {
        scheduledAtUtc: booking.scheduledAtUtc,
        durationMinutes: booking.durationMinutes,
        timezone: booking.timezone,
        consultantName: booking.consultantName,
      },
      emails,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[public-scheduler.book]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  getSchedulerContext,
  book,
};
