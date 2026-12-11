// XOLOLO 2026-12-11 — Xololo CRM PR 6 — email de confirmación con .ics.
//
// Cuando se crea un booking, se mandan dos emails con el mismo .ics:
//   · al prospecto    (actor buyer)
//   · al consultor    (actor seller)
//
// Ambos reciben el mismo UID en el .ics → clientes de calendario agrupan
// el invite y permiten un posterior update (SEQUENCE++ ) si se reschedulea.

const moment = require('moment-timezone');

const { renderEmailHtml } = require('./notifications/emailTemplates');
const { buildIcs } = require('./schedulerIcs');

const RESEND_URL = 'https://api.resend.com/emails';

const MARKETPLACE_ROOT_URL = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const esc = s =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatHuman = (utcIso, timezone) =>
  moment.tz(utcIso, timezone).format('dddd D [de] MMMM, HH:mm') + ' hrs';

const resendPostWithIcs = async ({
  to,
  subject,
  html,
  bodyText,
  replyTo,
  actor,
  icsContent,
  icsFilename,
}) => {
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';
  const effectiveReply = replyTo || process.env.EMAIL_REPLY_TO || fromAddress;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(
      `[schedulerEmail] → ${to} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`
    );
    return { ok: true, sent: false, mode: 'log_only', to };
  }

  const wrapped = renderEmailHtml({
    actor: actor || 'buyer',
    seller: null,
    title: subject,
    bodyHtml: html,
    bodyText,
    cta: null,
  });

  const attachments = icsContent
    ? [
        {
          filename: icsFilename || 'xololo-cita.ics',
          content: Buffer.from(icsContent, 'utf8').toString('base64'),
          contentType: 'text/calendar; method=REQUEST; charset=utf-8',
        },
      ]
    : undefined;

  try {
    const res = await fetch(RESEND_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: `${fromName} <${fromAddress}>`,
        to,
        subject,
        html: wrapped,
        reply_to: effectiveReply,
        attachments,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[schedulerEmail] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[schedulerEmail]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

const buildIcsForBooking = (booking, { method = 'REQUEST' } = {}) => {
  const folioShort = (booking.ticketId || '').slice(0, 8).toUpperCase();
  const summary = `Xololo · Videollamada pre-venta (${folioShort})`;
  const status = method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED';
  const meetingUrl = booking.meetingUrl || '';
  const description =
    (method === 'CANCEL' ? `Esta videollamada fue CANCELADA.\n\n` : ``) +
    `Videollamada pre-venta con Xololo.\n\n` +
    `Prospecto: ${booking.prospect?.name || '-'}\n` +
    `Consultor: ${booking.consultantName || booking.consultantEmail || '-'}\n` +
    `Folio: ${folioShort}\n` +
    (meetingUrl && method !== 'CANCEL' ? `\nLink de la videollamada:\n${meetingUrl}\n` : '');
  return buildIcs({
    uid: `${booking.id}@xololo.mx`,
    startUtcIso: booking.scheduledAtUtc,
    endUtcIso: moment
      .utc(booking.scheduledAtUtc)
      .add(booking.durationMinutes || 30, 'minutes')
      .toISOString(),
    summary,
    description,
    location: method === 'CANCEL' ? '' : meetingUrl || 'Videollamada (link por correo)',
    organizer: {
      name: booking.consultantName || 'Xololo',
      email: booking.consultantEmail || process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx',
    },
    attendees: [
      { name: booking.prospect?.name, email: booking.prospect?.email },
      { name: booking.consultantName, email: booking.consultantEmail },
    ].filter(a => a.email),
    method,
    sequence: booking.sequence || 0,
    status,
  });
};

const MARKETPLACE_ROOT_URL_FOR_SCHEDULER = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const buildMeetingBlock = booking => {
  if (!booking.meetingUrl) return '';
  return `
<div style="margin-top:14px;padding:14px 16px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px">
  <div style="font-size:12px;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px">Link de la videollamada</div>
  <a href="${esc(booking.meetingUrl)}" style="display:inline-block;padding:10px 16px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600">Unirme al llegar la hora</a>
  <div style="margin-top:8px;font-size:12px;color:#374151">O copia este link: <a href="${esc(booking.meetingUrl)}" style="color:#1d4ed8;word-break:break-all">${esc(booking.meetingUrl)}</a></div>
  <div style="margin-top:6px;font-size:11px;color:#6b7280">Se abre en el navegador — no necesitas instalar nada.</div>
</div>`;
};

const buildManageBlock = (booking, { showForProspect }) => {
  if (!showForProspect) return '';
  const url = `${MARKETPLACE_ROOT_URL_FOR_SCHEDULER}/contacto/agendar/${encodeURIComponent(
    booking.ticketToken || ''
  )}`;
  if (!booking.ticketToken) return '';
  return `
<p style="margin-top:14px;font-size:13px;color:#374151">¿Necesitas reagendar o cancelar? Usa este link: <a href="${esc(url)}" style="color:#2563eb">administrar mi cita</a></p>`;
};

const buildProspectHtml = (booking, { mode = 'created' } = {}) => {
  const when = formatHuman(booking.scheduledAtUtc, booking.timezone);
  const headline =
    mode === 'updated'
      ? 'Tu videollamada con Xololo fue reagendada.'
      : mode === 'cancelled'
      ? 'Tu videollamada con Xololo fue cancelada.'
      : 'Tu videollamada con Xololo está confirmada.';
  return `
<p>${esc(headline)}</p>
<table style="border-collapse:collapse;font-size:14px;margin-top:8px">
  <tr><td style="padding:4px 10px;color:#6b7280">${mode === 'cancelled' ? 'Era' : 'Cuándo'}</td><td style="padding:4px 10px"><strong>${esc(when)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Duración</td><td style="padding:4px 10px">${booking.durationMinutes || 30} min</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Consultor</td><td style="padding:4px 10px">${esc(booking.consultantName || booking.consultantEmail || '-')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Correo</td><td style="padding:4px 10px"><a href="mailto:${esc(booking.consultantEmail || '')}">${esc(booking.consultantEmail || '-')}</a></td></tr>
</table>
${mode === 'cancelled' ? '' : buildMeetingBlock(booking)}
<p style="margin-top:14px">Adjuntamos invite para tu calendario (.ics). Google, Outlook y Apple Calendar lo abren con un click${
    mode === 'updated' ? ' y lo actualizarán automáticamente' : mode === 'cancelled' ? ' y lo eliminarán automáticamente' : ''
  }.</p>
${buildManageBlock(booking, { showForProspect: mode !== 'cancelled' })}
`;
};

const buildConsultantHtml = (booking, { mode = 'created' } = {}) => {
  const when = formatHuman(booking.scheduledAtUtc, booking.timezone);
  const folioShort = (booking.ticketId || '').slice(0, 8).toUpperCase();
  const headline =
    mode === 'updated'
      ? `El prospecto reagendó la videollamada.`
      : mode === 'cancelled'
      ? `El prospecto canceló la videollamada.`
      : `Nueva videollamada agendada en Xololo CRM.`;
  return `
<p>${esc(headline)}</p>
<table style="border-collapse:collapse;font-size:14px;margin-top:8px">
  <tr><td style="padding:4px 10px;color:#6b7280">Folio</td><td style="padding:4px 10px"><strong>${esc(folioShort)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">${mode === 'cancelled' ? 'Era' : 'Cuándo'}</td><td style="padding:4px 10px"><strong>${esc(when)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Duración</td><td style="padding:4px 10px">${booking.durationMinutes || 30} min</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Prospecto</td><td style="padding:4px 10px">${esc(booking.prospect?.name || '-')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Correo</td><td style="padding:4px 10px"><a href="mailto:${esc(booking.prospect?.email || '')}">${esc(booking.prospect?.email || '-')}</a></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Teléfono</td><td style="padding:4px 10px">${esc(booking.prospect?.phone || '-')}</td></tr>
</table>
${mode === 'cancelled' ? '' : buildMeetingBlock(booking)}
<p style="margin-top:14px">Adjuntamos invite .ics ${mode === 'updated' ? 'con el nuevo horario' : mode === 'cancelled' ? 'para liberar el espacio en tu calendario' : 'para que caiga a tu calendario'}.</p>
`;
};

// XOLOLO 2026-12-11 — PR 7: emails según modo. 'created' = primer booking,
// 'updated' = reschedule (.ics METHOD:REQUEST + SEQUENCE++), 'cancelled'
// = (.ics METHOD:CANCEL). Clientes de calendario actualizan o eliminan
// el evento previo gracias al UID estable.
const sendBookingEmails = async ({ booking, mode = 'created' }) => {
  const icsMethod = mode === 'cancelled' ? 'CANCEL' : 'REQUEST';
  const ics = buildIcsForBooking(booking, { method: icsMethod });
  const folio = (booking.ticketId || '').slice(0, 8).toUpperCase();
  const when = formatHuman(booking.scheduledAtUtc, booking.timezone);
  const subjectVerb =
    mode === 'updated' ? 'Reagendada' : mode === 'cancelled' ? 'Cancelada' : 'Confirmada';
  const prospectSubject = `Videollamada Xololo ${subjectVerb.toLowerCase()} · ${when}`;
  const consultantSubject = `[Xololo CRM] ${subjectVerb} ${folio} · ${when}`;

  const [prospectRes, consultantRes] = await Promise.all([
    booking.prospect?.email
      ? resendPostWithIcs({
          to: booking.prospect.email,
          subject: prospectSubject,
          html: buildProspectHtml(booking, { mode }),
          bodyText:
            `Videollamada Xololo ${subjectVerb.toLowerCase()}.\n\n` +
            `${mode === 'cancelled' ? 'Era' : 'Cuándo'}: ${when}\n` +
            `Duración: ${booking.durationMinutes || 30} min\n` +
            `Consultor: ${booking.consultantName || booking.consultantEmail}\n` +
            (mode !== 'cancelled' && booking.meetingUrl
              ? `\nLink videollamada:\n${booking.meetingUrl}\n`
              : '') +
            `\nAdjuntamos el invite .ics.`,
          replyTo: booking.consultantEmail || undefined,
          actor: 'buyer',
          icsContent: ics,
          icsFilename: `xololo-${folio}.ics`,
        }).catch(e => ({ ok: false, reason: e?.message }))
      : Promise.resolve({ ok: false, reason: 'no_prospect_email' }),
    booking.consultantEmail
      ? resendPostWithIcs({
          to: booking.consultantEmail,
          subject: consultantSubject,
          html: buildConsultantHtml(booking, { mode }),
          bodyText:
            `Videollamada ${subjectVerb.toLowerCase()} (${folio}).\n\n` +
            `${mode === 'cancelled' ? 'Era' : 'Cuándo'}: ${when}\n` +
            `Prospecto: ${booking.prospect?.name || '-'} <${booking.prospect?.email || '-'}>\n` +
            `Tel: ${booking.prospect?.phone || '-'}` +
            (mode !== 'cancelled' && booking.meetingUrl
              ? `\n\nLink videollamada: ${booking.meetingUrl}`
              : ''),
          replyTo: booking.prospect?.email || undefined,
          actor: 'seller',
          icsContent: ics,
          icsFilename: `xololo-${folio}.ics`,
        }).catch(e => ({ ok: false, reason: e?.message }))
      : Promise.resolve({ ok: false, reason: 'no_consultant_email' }),
  ]);

  return {
    prospectEmail: !!prospectRes?.ok,
    consultantEmail: !!consultantRes?.ok,
  };
};

// Compat: antes se llamaba sendBookingConfirmations. Mantengo el nombre
// para no romper public-scheduler PR 6; internamente delega al nuevo.
const sendBookingConfirmations = ({ booking }) =>
  sendBookingEmails({ booking, mode: 'created' });

const sendBookingUpdate = ({ booking }) =>
  sendBookingEmails({ booking, mode: 'updated' });

const sendBookingCancel = ({ booking }) =>
  sendBookingEmails({ booking, mode: 'cancelled' });

module.exports = {
  sendBookingConfirmations,
  sendBookingUpdate,
  sendBookingCancel,
  buildIcsForBooking,
};
