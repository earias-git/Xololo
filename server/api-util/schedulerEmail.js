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

const buildIcsForBooking = booking => {
  const folioShort = (booking.ticketId || '').slice(0, 8).toUpperCase();
  const summary = `Xololo · Videollamada pre-venta (${folioShort})`;
  const description =
    `Videollamada pre-venta con Xololo.\n\n` +
    `Prospecto: ${booking.prospect?.name || '-'}\n` +
    `Consultor: ${booking.consultantName || booking.consultantEmail || '-'}\n` +
    `Folio: ${folioShort}\n\n` +
    `El consultor te enviará el link de la videollamada al correo.\n`;
  return buildIcs({
    uid: `${booking.id}@xololo.mx`,
    startUtcIso: booking.scheduledAtUtc,
    endUtcIso: moment
      .utc(booking.scheduledAtUtc)
      .add(booking.durationMinutes || 30, 'minutes')
      .toISOString(),
    summary,
    description,
    location: 'Videollamada (link por correo)',
    organizer: {
      name: booking.consultantName || 'Xololo',
      email: booking.consultantEmail || process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx',
    },
    attendees: [
      { name: booking.prospect?.name, email: booking.prospect?.email },
      { name: booking.consultantName, email: booking.consultantEmail },
    ].filter(a => a.email),
  });
};

const buildProspectHtml = booking => {
  const when = formatHuman(booking.scheduledAtUtc, booking.timezone);
  return `
<p>Tu videollamada con Xololo está confirmada.</p>
<table style="border-collapse:collapse;font-size:14px;margin-top:8px">
  <tr><td style="padding:4px 10px;color:#6b7280">Cuándo</td><td style="padding:4px 10px"><strong>${esc(when)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Duración</td><td style="padding:4px 10px">${booking.durationMinutes || 30} min</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Consultor</td><td style="padding:4px 10px">${esc(booking.consultantName || booking.consultantEmail || '-')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Correo</td><td style="padding:4px 10px"><a href="mailto:${esc(booking.consultantEmail || '')}">${esc(booking.consultantEmail || '-')}</a></td></tr>
</table>
<p style="margin-top:14px">Adjuntamos el invite para tu calendario (.ics). Google, Outlook y Apple Calendar lo abren con un click.</p>
<p>Si no puedes conectarte, responde a este correo y te reagendamos.</p>
`;
};

const buildConsultantHtml = booking => {
  const when = formatHuman(booking.scheduledAtUtc, booking.timezone);
  const folioShort = (booking.ticketId || '').slice(0, 8).toUpperCase();
  return `
<p>Nueva videollamada agendada en Xololo CRM.</p>
<table style="border-collapse:collapse;font-size:14px;margin-top:8px">
  <tr><td style="padding:4px 10px;color:#6b7280">Folio</td><td style="padding:4px 10px"><strong>${esc(folioShort)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Cuándo</td><td style="padding:4px 10px"><strong>${esc(when)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Duración</td><td style="padding:4px 10px">${booking.durationMinutes || 30} min</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Prospecto</td><td style="padding:4px 10px">${esc(booking.prospect?.name || '-')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Correo</td><td style="padding:4px 10px"><a href="mailto:${esc(booking.prospect?.email || '')}">${esc(booking.prospect?.email || '-')}</a></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Teléfono</td><td style="padding:4px 10px">${esc(booking.prospect?.phone || '-')}</td></tr>
</table>
<p style="margin-top:14px">Adjuntamos invite .ics para que caiga a tu calendario. Recuerda enviar el link de la videollamada (Meet, Zoom, etc.) al correo del prospecto.</p>
`;
};

const sendBookingConfirmations = async ({ booking }) => {
  const ics = buildIcsForBooking(booking);
  const folio = (booking.ticketId || '').slice(0, 8).toUpperCase();
  const when = formatHuman(booking.scheduledAtUtc, booking.timezone);
  const prospectSubject = `Videollamada Xololo confirmada · ${when}`;
  const consultantSubject = `[Xololo CRM] Agendado ${folio} · ${when}`;

  const [prospectRes, consultantRes] = await Promise.all([
    booking.prospect?.email
      ? resendPostWithIcs({
          to: booking.prospect.email,
          subject: prospectSubject,
          html: buildProspectHtml(booking),
          bodyText:
            `Videollamada Xololo confirmada.\n\n` +
            `Cuándo: ${when}\n` +
            `Duración: ${booking.durationMinutes || 30} min\n` +
            `Consultor: ${booking.consultantName || booking.consultantEmail}\n\n` +
            `Adjuntamos el invite .ics.`,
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
          html: buildConsultantHtml(booking),
          bodyText:
            `Nueva videollamada agendada (${folio}).\n\n` +
            `Cuándo: ${when}\n` +
            `Prospecto: ${booking.prospect?.name || '-'} <${booking.prospect?.email || '-'}>\n` +
            `Tel: ${booking.prospect?.phone || '-'}`,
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

module.exports = {
  sendBookingConfirmations,
  buildIcsForBooking,
};
