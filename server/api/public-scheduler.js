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
  updateBooking,
  cancelBooking,
  getBookingById,
  hasBookingAt,
} = require('../api-util/schedulerStorage');
const { generateFreeSlots, groupSlotsByDay } = require('../api-util/schedulerEngine');
const {
  sendBookingConfirmations,
  sendBookingUpdate,
  sendBookingCancel,
} = require('../api-util/schedulerEmail');
const { isSellerProspectTopic } = require('../api-util/contactTopics');
const {
  createEventForBooking,
  updateEventTime,
  cancelEvent,
} = require('../api-util/googleCalendarEvents');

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
    const { slots, timezone, durationMinutes, windowDays } = await generateFreeSlots(
      availability,
      consultantUserId
    );
    const days = groupSlotsByDay({ slots, timezone });

    if (alreadyBooked) {
      return res.json({
        ok: true,
        state: 'already_booked',
        booking: {
          scheduledAtUtc: ticket.booking.scheduledAtUtc,
          timezone: ticket.booking.timezone,
          durationMinutes: ticket.booking.durationMinutes,
          consultantName: ticket.booking.consultantName,
          meetingUrl: ticket.booking.meetingUrl || null,
        },
        // PR 7: incluimos slots para habilitar reschedule inline.
        days,
        durationMinutes,
        windowDays,
      });
    }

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
      ticketToken: ticket.token,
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

    // XOLOLO 2026-12-14 PR 15: si el consultor tiene Google Calendar
    // conectado, creamos el evento allá con Meet link y lo usamos como
    // meetingUrl (reemplaza al default Jitsi). Si falla por cualquier
    // razón, el booking ya tiene su Jitsi auto-link como fallback.
    try {
      const google = await createEventForBooking({
        consultantUserId,
        booking,
      });
      if (google?.meetingUrl) {
        booking.meetingUrl = google.meetingUrl;
        booking.googleEventId = google.eventId;
        booking.meetingProvider = 'google_meet';
        await updateBooking(booking.id, {
          meetingUrl: google.meetingUrl,
          googleEventId: google.eventId,
          meetingProvider: 'google_meet',
        });
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.book google]', e?.message);
      // Mantenemos el Jitsi fallback — no se rompe el booking.
    }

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
      meetingUrl: booking.meetingUrl || null,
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

// -------------------------------------------------------------------
// POST /api/public/scheduler/:token/reschedule
// -------------------------------------------------------------------

const reschedule = async (req, res) => {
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
    const bookingId = ticket.booking?.id;
    if (!bookingId || ticket.booking?.status !== 'confirmed') {
      return res.status(409).json({ error: 'no_active_booking' });
    }
    const consultantUserId = ticket.assignedTo?.userId;
    if (!consultantUserId) return res.status(409).json({ error: 'no_consultant' });

    const [consultant, availability, existing] = await Promise.all([
      getConsultant(consultantUserId),
      getAvailability(consultantUserId),
      getBookingById(bookingId),
    ]);
    if (!consultant || !consultant.isActive) {
      return res.status(409).json({ error: 'consultant_unavailable' });
    }
    if (!hasAnyAvailability(availability)) {
      return res.status(409).json({ error: 'no_availability' });
    }
    if (!existing || existing.status === 'cancelled') {
      return res.status(409).json({ error: 'no_active_booking' });
    }

    // Verifica que el slot elegido esté libre (ignora el slot que la
    // reserva actual ocupa — si eligen "el mismo", es noop).
    if (slotUtcIso === existing.scheduledAtUtc) {
      return res.status(400).json({ error: 'same_slot' });
    }
    const { slots } = await generateFreeSlots(availability, consultantUserId);
    const slot = slots.find(s => s.startUtcIso === slotUtcIso);
    if (!slot) return res.status(409).json({ error: 'slot_unavailable' });
    if (await hasBookingAt(consultantUserId, slotUtcIso)) {
      return res.status(409).json({ error: 'slot_unavailable' });
    }

    const updated = await updateBooking(bookingId, { scheduledAtUtc: slotUtcIso });

    // PR 15: propagar al evento Google si existe.
    if (existing.googleEventId) {
      try {
        await updateEventTime({
          consultantUserId,
          eventId: existing.googleEventId,
          booking: updated,
        });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[public-scheduler.reschedule google]', e?.message);
      }
    }

    const now = new Date().toISOString();
    ticket.booking = {
      ...ticket.booking,
      status: 'confirmed',
      scheduledAtUtc: updated.scheduledAtUtc,
      updatedAt: now,
    };
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: now,
      by: 'prospect',
      type: 'scheduler_rescheduled',
      note: `new_slot=${slotUtcIso}`,
    });
    try {
      await updateTicket(ticket);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.reschedule updateTicket]', e?.message);
    }

    let emails = { prospectEmail: false, consultantEmail: false };
    try {
      emails = await sendBookingUpdate({ booking: updated });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.reschedule emails]', e?.message);
    }

    return res.json({
      ok: true,
      booking: {
        scheduledAtUtc: updated.scheduledAtUtc,
        durationMinutes: updated.durationMinutes,
        timezone: updated.timezone,
        consultantName: updated.consultantName,
        meetingUrl: updated.meetingUrl || null,
      },
      emails,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[public-scheduler.reschedule]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// -------------------------------------------------------------------
// POST /api/public/scheduler/:token/cancel
// -------------------------------------------------------------------

const cancel = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json({ error: 'token_required' });
    const ticket = await getTicketByToken(token);
    if (!ticket) return res.status(404).json({ error: 'not_found' });
    if (ticket.status === 'closed') return res.status(410).json({ error: 'ticket_closed' });
    const bookingId = ticket.booking?.id;
    if (!bookingId || ticket.booking?.status !== 'confirmed') {
      return res.status(409).json({ error: 'no_active_booking' });
    }

    const cancelled = await cancelBooking(bookingId);

    // PR 15: borra el evento de Google Calendar si existía.
    if (cancelled.googleEventId) {
      try {
        await cancelEvent({
          consultantUserId: cancelled.consultantUserId,
          eventId: cancelled.googleEventId,
        });
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[public-scheduler.cancel google]', e?.message);
      }
    }

    const now = new Date().toISOString();
    ticket.booking = {
      ...ticket.booking,
      status: 'cancelled',
      cancelledAt: now,
    };
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: now,
      by: 'prospect',
      type: 'scheduler_cancelled',
    });
    try {
      await updateTicket(ticket);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.cancel updateTicket]', e?.message);
    }

    try {
      await sendBookingCancel({ booking: cancelled });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[public-scheduler.cancel emails]', e?.message);
    }

    return res.json({ ok: true });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[public-scheduler.cancel]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  getSchedulerContext,
  book,
  reschedule,
  cancel,
};
