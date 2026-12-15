// XOLOLO 2026-12-10 — Xololo CRM PR 1 email handlers.
//
// Dos envíos al crear un ticket de contacto:
//   1. Acuse al interesado  (buyer-facing, cálido, confirma recepción)
//   2. Aviso a Xololo       (ops-facing, texto crudo con detalles)
//
// Mismo patrón que quoteEmail.js: Resend + renderEmailHtml; sin API key
// cae a log_only para no romper el submit en dev.

const { renderEmailHtml } = require('./notifications/emailTemplates');
const { isSellerProspectTopic } = require('./contactTopics');

const RESEND_URL = 'https://api.resend.com/emails';

const MARKETPLACE_ROOT_URL = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const OPS_INBOX = process.env.CONTACT_OPS_INBOX || 'earias@jmtconsultores.mx';

const esc = s =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const TOPIC_LABELS = {
  presentacion_xololo: 'Presentación Xololo',
  publicar_producto: 'Publicar un producto',
  configurar_tienda: 'Configurar mi tienda',
  onboarding: 'Onboarding de mi tienda',
  envios: 'Dudas de paquetería / envíos',
  pagos: 'Cobros / pagos',
  comprar_seguro: 'Comprar con seguridad',
  comunidad_opf: 'Comunidad OPF (Sector Verde)',
  reportar_problema: 'Reportar un problema',
  otro: 'Otro',
};
const topicLabel = t => TOPIC_LABELS[t] || t || '—';

const buildAcademyBlock = ({ academyVideo }) => {
  if (!academyVideo) return '';
  return `
<div style="margin-top:18px;padding:14px 16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px">
  <div style="font-size:12px;color:#166534;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px">Xololo Academy</div>
  <div style="font-size:15px;font-weight:600;color:#111827;margin-bottom:4px">Mientras esperas al consultor:</div>
  <div style="font-size:14px;color:#111827;margin-bottom:6px"><strong>${esc(academyVideo.title)}</strong></div>
  <div style="font-size:13px;color:#374151;margin-bottom:10px">${esc(academyVideo.description || '')}</div>
  <a href="${esc(academyVideo.videoUrl)}" style="display:inline-block;padding:8px 14px;background:#16a34a;color:#fff;text-decoration:none;border-radius:6px;font-size:13px;font-weight:600">Ver recurso</a>
</div>`;
};

// XOLOLO 2026-12-11 / 2026-12-14 — PR 5/6 + modalidades.
// Bloque "cómo te contactamos" en el ack email. Se renderiza SOLO si:
//  · ticket.context.wantsConsultant === true
//  · ticket.context.topic ∈ SELLER_PROSPECT_TOPICS
//  · ticket.assignedTo existe
//  · ticket.token existe
//
// Si el prospecto eligió videollamada, va un CTA al scheduler propio.
// Si eligió llamada o presencial, va un aviso que el consultor lo
// contactará por esa vía (sin CTA). Si eligió varias, van todos los
// bloques que apliquen.
const PREF_LABELS = {
  call: 'Llamada telefónica',
  video: 'Videollamada',
  inperson: 'Reunión presencial',
};

const buildCalendlyBlock = ({ ticket }) => {
  if (!ticket?.context?.wantsConsultant) return '';
  if (!isSellerProspectTopic(ticket?.context?.topic)) return '';
  if (!ticket?.assignedTo) return '';
  if (!ticket?.token) return '';
  const prefs = Array.isArray(ticket?.context?.contactPreferences)
    ? ticket.context.contactPreferences
    : [];
  // Compat: tickets antiguos sin contactPreferences — asumir videollamada.
  const effectivePrefs = prefs.length > 0 ? prefs : ['video'];
  const consultantName = ticket?.assignedTo?.name || 'un consultor Xololo';
  const url = `${MARKETPLACE_ROOT_URL}/contacto/agendar/${encodeURIComponent(ticket.token)}`;
  const blocks = [];
  if (effectivePrefs.includes('video')) {
    blocks.push(`
<div style="margin-top:18px;padding:16px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px">
  <div style="font-size:12px;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px">Videollamada de consultoría</div>
  <div style="font-size:15px;font-weight:600;color:#111827;margin-bottom:4px">Agenda tu videollamada con ${esc(consultantName)}</div>
  <div style="font-size:13px;color:#374151;margin-bottom:12px">Elige un horario que te acomode. Nos conectamos por video, te mostramos cómo funciona Xololo para vendedores y resolvemos tus dudas antes de que publiques.</div>
  <a href="${esc(url)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600">Agendar videollamada</a>
</div>`);
  }
  const nonVideo = effectivePrefs.filter(p => p !== 'video' && PREF_LABELS[p]);
  if (nonVideo.length > 0) {
    const list = nonVideo.map(p => PREF_LABELS[p].toLowerCase()).join(' o ');
    blocks.push(`
<div style="margin-top:12px;padding:14px 16px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:8px">
  <div style="font-size:12px;color:#0369a1;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:6px">Contacto directo</div>
  <div style="font-size:14px;color:#111827">Pediste que te contactemos por <strong>${esc(list)}</strong>. ${esc(consultantName)} te escribirá o llamará en las próximas horas hábiles para coordinar.</div>
</div>`);
  }
  return blocks.join('\n');
};

const buildAckHtml = ({ ticket, academyVideo }) => {
  const folio = (ticket.id || '').slice(0, 8).toUpperCase();
  const first = (ticket.requester?.name || '').split(/\s+/)[0] || '';
  return `
<p>Hola${first ? ' ' + esc(first) : ''},</p>
<p>Recibimos tu mensaje en Xololo. Un consultor lo está revisando y te escribirá lo antes posible al correo <strong>${esc(
    ticket.requester?.email || ''
  )}</strong>.</p>
<p>Guarda este folio por si necesitas referenciarlo: <strong>${esc(folio)}</strong></p>
<p style="margin-top:18px;color:#6b7280;font-size:13px">Tema: ${esc(topicLabel(ticket.context?.topic))}<br/>
Estado: ${esc(ticket.context?.state || '—')}</p>
${buildCalendlyBlock({ ticket })}
${buildAcademyBlock({ academyVideo })}
<p style="margin-top:14px">Mientras tanto, puedes explorar la plataforma en <a href="${MARKETPLACE_ROOT_URL}">${MARKETPLACE_ROOT_URL}</a>.</p>
<p style="margin-top:18px;color:#6b7280;font-size:12px">Si no fuiste tú quien envió este mensaje, ignóralo.</p>
`;
};

const buildOpsHtml = ({ ticket }) => {
  const folio = (ticket.id || '').slice(0, 8).toUpperCase();
  return `
<p><strong>Nuevo contacto</strong> — folio ${esc(folio)}</p>
<table style="border-collapse:collapse;font-size:14px">
  <tr><td style="padding:4px 10px;color:#6b7280">Nombre</td><td style="padding:4px 10px"><strong>${esc(
    ticket.requester?.name || '—'
  )}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Email</td><td style="padding:4px 10px"><a href="mailto:${esc(
    ticket.requester?.email || ''
  )}">${esc(ticket.requester?.email || '—')}</a></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Teléfono</td><td style="padding:4px 10px">${esc(
    ticket.requester?.phone || '—'
  )}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Estado</td><td style="padding:4px 10px">${esc(
    ticket.context?.state || '—'
  )}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Tema</td><td style="padding:4px 10px">${esc(
    topicLabel(ticket.context?.topic)
  )}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280;vertical-align:top">Mensaje</td><td style="padding:4px 10px;white-space:pre-wrap">${esc(
    ticket.message || '—'
  )}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Origen</td><td style="padding:4px 10px">${esc(
    ticket.source || 'web_form'
  )}</td></tr>
</table>
<p style="margin-top:14px;color:#6b7280;font-size:12px">La asignación automática llega en PR 3. Por ahora este lead queda en la cola abierta.</p>
`;
};

const resendPost = async ({ to, subject, html, bodyText, replyTo, actor }) => {
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';
  const effectiveReply = replyTo || process.env.EMAIL_REPLY_TO || fromAddress;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(`[contactEmail] → ${to} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`);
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
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[contactEmail] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[contactEmail]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

const sendContactAck = async ({ ticket, academyVideo }) => {
  const to = ticket?.requester?.email;
  if (!to) return { ok: false, reason: 'no_recipient' };
  const folio = (ticket.id || '').slice(0, 8).toUpperCase();
  const subject = `Recibimos tu mensaje — folio ${folio}`;
  // XOLOLO 2026-12-14 — DIAG temporal del CTA Agendar para debug bug mail.
  // eslint-disable-next-line no-console
  console.log(
    `[contactEmail.ack DIAG] folio=${folio} wantsConsultant=${ticket?.context?.wantsConsultant} topic=${ticket?.context?.topic} isSellerProspect=${isSellerProspectTopic(ticket?.context?.topic)} hasAssignedTo=${!!ticket?.assignedTo} hasToken=${!!ticket?.token}`
  );
  const html = buildAckHtml({ ticket, academyVideo });
  const schedulerUrl =
    ticket?.context?.wantsConsultant &&
    isSellerProspectTopic(ticket?.context?.topic) &&
    ticket?.assignedTo &&
    ticket?.token
      ? `${MARKETPLACE_ROOT_URL}/contacto/agendar/${encodeURIComponent(ticket.token)}`
      : null;
  const calendlyText = schedulerUrl
    ? `\n\nAgenda tu videollamada de consultoría:\n${schedulerUrl}\n`
    : '';
  const academyText = academyVideo
    ? `\n\nMientras esperas al consultor, Xololo Academy:\n${academyVideo.title}\n${academyVideo.videoUrl}\n`
    : '';
  const bodyText =
    `Hola,\n\nRecibimos tu mensaje en Xololo. Un consultor lo está revisando y te escribirá lo antes posible.\n\n` +
    `Folio: ${folio}\nTema: ${topicLabel(ticket.context?.topic)}` +
    calendlyText +
    academyText +
    `\n\nMientras tanto, puedes explorar la plataforma en ${MARKETPLACE_ROOT_URL}.`;
  return resendPost({ to, subject, html, bodyText, actor: 'buyer' });
};

const sendContactOpsNotice = async ({ ticket }) => {
  const to = OPS_INBOX;
  const folio = (ticket.id || '').slice(0, 8).toUpperCase();
  const subject = `[Xololo CRM] Nuevo contacto · ${
    ticket.requester?.name || 'sin nombre'
  } · ${folio}`;
  const html = buildOpsHtml({ ticket });
  const bodyText =
    `Nuevo contacto (${folio})\n` +
    `Nombre: ${ticket.requester?.name || '—'}\n` +
    `Email:  ${ticket.requester?.email || '—'}\n` +
    `Tel:    ${ticket.requester?.phone || '—'}\n` +
    `Estado: ${ticket.context?.state || '—'}\n` +
    `Tema:   ${topicLabel(ticket.context?.topic)}\n\n` +
    `Mensaje:\n${ticket.message || '—'}\n`;
  const replyTo = ticket.requester?.email || undefined;
  return resendPost({ to, subject, html, bodyText, replyTo, actor: 'seller' });
};

// XOLOLO 2026-12-10 — PR 3: aviso al consultor asignado. Se dispara
// después de que el motor de asignación (contactAssignment) le adjudicó
// el ticket. El consultor ve quién pregunta, por qué + CTA al inbox OPS
// /ops/contact (el inbox propio llega en PR 5).

const buildConsultantHtml = ({ ticket, inboxUrl }) => {
  const folio = (ticket.id || '').slice(0, 8).toUpperCase();
  const topic = topicLabel(ticket.context?.topic);
  const wantsCall =
    ticket?.context?.wantsConsultant && isSellerProspectTopic(ticket?.context?.topic);
  const prefs = Array.isArray(ticket?.context?.contactPreferences)
    ? ticket.context.contactPreferences.filter(p => PREF_LABELS[p])
    : [];
  const prefsHuman = prefs.length > 0
    ? prefs.map(p => PREF_LABELS[p]).join(', ')
    : 'videollamada (sin modalidad explícita)';
  const callBadge = wantsCall
    ? `<p style="margin-top:10px;padding:10px 12px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;font-size:13px">El prospecto pidió una consultoría — modalidad(es): <strong>${esc(prefsHuman)}</strong>.<br/><br/>${prefs.includes('video') || prefs.length === 0 ? `Para videollamada: le enviamos el link del scheduler Xololo. La reserva caerá en tu agenda como <strong>Google Meet</strong> si conectaste Google Calendar en <code>/ops/consultor → Mi perfil</code>; si no, como Jitsi. Define o actualiza tus horarios en <code>/ops/consultor → Mi perfil → Configurar mis horarios</code>.` : ''}${prefs.filter(p => p !== 'video').length > 0 ? `<br/><br/>Para ${esc(prefs.filter(p => p !== 'video').map(p => PREF_LABELS[p].toLowerCase()).join(' / '))}: contáctalo tú directo por email o teléfono — todavía no armamos tracking de ese hilo en el CRM.` : ''}</p>`
    : '';
  return `
<p>Te asignaron un lead en Xololo CRM.</p>
<table style="border-collapse:collapse;font-size:14px">
  <tr><td style="padding:4px 10px;color:#6b7280">Folio</td><td style="padding:4px 10px"><strong>${esc(folio)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Nombre</td><td style="padding:4px 10px">${esc(ticket.requester?.name || '—')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Email</td><td style="padding:4px 10px"><a href="mailto:${esc(ticket.requester?.email || '')}?subject=Xololo%20%E2%80%94%20Folio%20${esc(folio)}">${esc(ticket.requester?.email || '—')}</a></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Teléfono</td><td style="padding:4px 10px">${esc(ticket.requester?.phone || '—')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Estado</td><td style="padding:4px 10px">${esc(ticket.context?.state || '—')}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Tema</td><td style="padding:4px 10px">${esc(topic)}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Razón asignación</td><td style="padding:4px 10px"><code>${esc(ticket.assignedTo?.reason || '—')}</code></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280;vertical-align:top">Mensaje</td><td style="padding:4px 10px;white-space:pre-wrap">${esc(ticket.message || '—')}</td></tr>
</table>
${callBadge}
<p style="margin-top:14px">Responde directo al email del cliente — hasta que armemos el reply trackeado el hilo no vuelve al CRM.</p>
`;
};

const sendConsultantAssignedEmail = async ({ ticket, consultant }) => {
  const to = consultant?.email;
  if (!to) return { ok: false, reason: 'no_consultant_email' };
  const folio = (ticket.id || '').slice(0, 8).toUpperCase();
  const subject = `[Xololo CRM] Nuevo lead asignado · ${
    ticket.requester?.name || 'sin nombre'
  } · ${folio}`;
  const inboxUrl = `${MARKETPLACE_ROOT_URL}/ops/contact`;
  const html = buildConsultantHtml({ ticket, inboxUrl });
  const bodyText =
    `Lead asignado (${folio})\n` +
    `Cliente: ${ticket.requester?.name || '—'} <${ticket.requester?.email || '—'}>\n` +
    `Tel: ${ticket.requester?.phone || '—'}\n` +
    `Estado: ${ticket.context?.state || '—'}\n` +
    `Tema: ${topicLabel(ticket.context?.topic)}\n` +
    `Razón: ${ticket.assignedTo?.reason || '—'}\n\n` +
    `Mensaje:\n${ticket.message || '—'}\n`;
  const replyTo = ticket.requester?.email || undefined;
  return resendPost({ to, subject, html, bodyText, replyTo, actor: 'seller' });
};

module.exports = {
  sendContactAck,
  sendContactOpsNotice,
  sendConsultantAssignedEmail,
  TOPIC_LABELS,
};
