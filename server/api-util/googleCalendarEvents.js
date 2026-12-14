// XOLOLO 2026-12-14 — Xololo CRM PR 15 — Google Calendar API wrapper.
//
// Expone operaciones de alto nivel sobre el calendar del consultor
// (identificado por su refresh_token):
//   · createEventForBooking    crea evento + Meet link
//   · updateEventTime          mueve el evento (reschedule)
//   · cancelEvent              borra el evento
//
// Siempre devuelve degradación suave: si no hay tokens, Google rechaza,
// o algo sale mal, los callers hacen fallback a Jitsi.

const {
  getTokens,
  putTokens,
  deleteTokens,
} = require('./googleTokenStorage');
const { refreshAccessToken } = require('./googleOAuth');

const BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

// Devuelve un access_token válido (refresca si es necesario) o null si
// el consultor no está conectado / su token fue revocado.
const getFreshAccessToken = async consultantUserId => {
  const tokens = await getTokens(consultantUserId);
  if (!tokens?.refreshToken) return null;
  // Buffer de 60 s para evitar race con expiración cercana.
  if (
    tokens.accessToken &&
    tokens.expiresAt &&
    new Date(tokens.expiresAt).getTime() > Date.now() + 60 * 1000
  ) {
    return tokens.accessToken;
  }
  try {
    const fresh = await refreshAccessToken(tokens.refreshToken);
    const expiresAt = new Date(Date.now() + (fresh.expires_in || 3600) * 1000).toISOString();
    await putTokens(consultantUserId, {
      accessToken: fresh.access_token,
      // Google rara vez rota refresh_token; preservamos el actual.
      refreshToken: fresh.refresh_token || tokens.refreshToken,
      expiresAt,
      email: tokens.email,
    });
    return fresh.access_token;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[googleCalendarEvents.refresh]', consultantUserId, e?.message);
    // Si Google regresa invalid_grant, el refresh_token fue revocado;
    // limpiamos el storage para que la UI muestre "reconectar".
    if (e?.message?.includes('invalid_grant')) {
      try {
        await deleteTokens(consultantUserId);
      } catch (_) {
        // ignore
      }
    }
    return null;
  }
};

// Construye el payload de un evento Calendar a partir de un booking.
const buildEventPayload = ({ booking, meetingSummary, meetingDescription }) => {
  const folioShort = (booking.ticketId || '').slice(0, 8).toUpperCase();
  const endIso = new Date(
    new Date(booking.scheduledAtUtc).getTime() + (booking.durationMinutes || 30) * 60 * 1000
  ).toISOString();
  const attendees = [];
  if (booking.prospect?.email) {
    attendees.push({ email: booking.prospect.email, displayName: booking.prospect.name || undefined });
  }
  return {
    summary: meetingSummary || `Xololo · Videollamada pre-venta (${folioShort})`,
    description:
      meetingDescription ||
      `Videollamada pre-venta con Xololo.\n\n` +
        `Prospecto: ${booking.prospect?.name || '-'}\n` +
        `Folio: ${folioShort}\n` +
        (booking.prospect?.email ? `Email: ${booking.prospect.email}\n` : '') +
        (booking.prospect?.phone ? `Teléfono: ${booking.prospect.phone}\n` : ''),
    start: {
      dateTime: booking.scheduledAtUtc,
      timeZone: booking.timezone || 'America/Mexico_City',
    },
    end: {
      dateTime: endIso,
      timeZone: booking.timezone || 'America/Mexico_City',
    },
    attendees,
    extendedProperties: {
      private: {
        xololoBookingId: booking.id || '',
        xololoTicketId: booking.ticketId || '',
      },
    },
    conferenceData: {
      createRequest: {
        requestId: `xololo-${booking.id || Date.now()}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    },
    reminders: { useDefault: true },
  };
};

// Crea el evento + conference. Devuelve { eventId, meetingUrl, htmlLink }
// o null si no se pudo (caller hace fallback a Jitsi).
const createEventForBooking = async ({ consultantUserId, booking }) => {
  const accessToken = await getFreshAccessToken(consultantUserId);
  if (!accessToken) return null;
  try {
    const resp = await fetch(
      `${BASE}?conferenceDataVersion=1&sendUpdates=all`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(buildEventPayload({ booking })),
      }
    );
    if (!resp.ok) {
      // eslint-disable-next-line no-console
      console.warn('[googleCalendarEvents.create] status', resp.status);
      return null;
    }
    const data = await resp.json();
    return {
      eventId: data.id,
      meetingUrl: data.hangoutLink || null,
      htmlLink: data.htmlLink || null,
    };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[googleCalendarEvents.create]', e?.message);
    return null;
  }
};

const updateEventTime = async ({ consultantUserId, eventId, booking }) => {
  if (!eventId) return null;
  const accessToken = await getFreshAccessToken(consultantUserId);
  if (!accessToken) return null;
  const endIso = new Date(
    new Date(booking.scheduledAtUtc).getTime() + (booking.durationMinutes || 30) * 60 * 1000
  ).toISOString();
  try {
    const resp = await fetch(`${BASE}/${encodeURIComponent(eventId)}?sendUpdates=all`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        start: {
          dateTime: booking.scheduledAtUtc,
          timeZone: booking.timezone || 'America/Mexico_City',
        },
        end: { dateTime: endIso, timeZone: booking.timezone || 'America/Mexico_City' },
      }),
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[googleCalendarEvents.update]', e?.message);
    return null;
  }
};

const cancelEvent = async ({ consultantUserId, eventId }) => {
  if (!eventId) return false;
  const accessToken = await getFreshAccessToken(consultantUserId);
  if (!accessToken) return false;
  try {
    const resp = await fetch(`${BASE}/${encodeURIComponent(eventId)}?sendUpdates=all`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    return resp.ok || resp.status === 410;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[googleCalendarEvents.cancel]', e?.message);
    return false;
  }
};

module.exports = {
  getFreshAccessToken,
  createEventForBooking,
  updateEventTime,
  cancelEvent,
};
