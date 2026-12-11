// XOLOLO 2026-12-11 — Xololo CRM PR 8 — email de outreach outbound.
//
// Lo envía el consultor desde /ops/consultor a un prospecto registrado
// por él. Template fijo con 3 CTAs opcionales:
//   1. Xololo Academy    (link a /academia)
//   2. Agendar videollamada  (link al scheduler Xololo con el token
//                             del ticket del prospecto)
//   3. Video promocional (si viene URL)
//
// Reply-to: email del consultor. El prospecto responde directo al
// consultor; hasta PR 9+ el hilo no vuelve al CRM.

const { renderEmailHtml } = require('./notifications/emailTemplates');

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

const paragraphs = text =>
  String(text || '')
    .split(/\n\s*\n/)
    .map(p => `<p>${esc(p).replace(/\n/g, '<br/>')}</p>`)
    .join('\n');

const ctaButton = ({ href, label, bg }) =>
  `<a href="${esc(href)}" style="display:inline-block;padding:10px 18px;margin:4px 6px 4px 0;background:${bg};color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600">${esc(label)}</a>`;

const buildOutreachHtml = ({
  ticket,
  consultant,
  personalMessage,
  videoUrl,
  includeAcademy,
  schedulerUrl,
}) => {
  const first = (ticket.requester?.name || '').split(/\s+/)[0] || '';
  const business = ticket.requester?.businessName
    ? `<p style="margin-top:6px;color:#6b7280;font-size:13px">Para <strong>${esc(
        ticket.requester.businessName
      )}</strong></p>`
    : '';
  const introPersonal = personalMessage
    ? paragraphs(personalMessage)
    : `<p>Soy ${esc(
        consultant.displayName || 'parte del equipo Xololo'
      )}, consultor en Xololo. Te contacto porque creemos que lo que vendes encaja muy bien en nuestro marketplace mexicano de productos.</p>
<p>Xololo es la plataforma donde vendedores en México publican sus productos con pago protegido, envíos resueltos y comunidad especializada. Me gustaría contarte más.</p>`;

  const ctas = [];
  if (schedulerUrl) {
    ctas.push(ctaButton({ href: schedulerUrl, label: 'Agendar videollamada', bg: '#2563eb' }));
  }
  if (includeAcademy) {
    ctas.push(
      ctaButton({
        href: `${MARKETPLACE_ROOT_URL}/academia`,
        label: 'Ver Xololo Academy',
        bg: '#16a34a',
      })
    );
  }
  if (videoUrl) {
    ctas.push(ctaButton({ href: videoUrl, label: 'Ver video de Xololo', bg: '#7c3aed' }));
  }
  const ctasHtml = ctas.length
    ? `<div style="margin-top:18px">${ctas.join('')}</div>`
    : '';

  return `
<p>Hola${first ? ' ' + esc(first) : ''},</p>
${business}
${introPersonal}
${ctasHtml}
<p style="margin-top:18px;color:#374151">Cualquier duda, responde este correo — me llega directo.</p>
<p style="color:#374151">Un abrazo,<br/>
${esc(consultant.displayName || consultant.email)}<br/>
<span style="color:#6b7280;font-size:13px">Consultor · Xololo</span></p>
`;
};

const sendProspectOutreach = async ({
  ticket,
  consultant,
  personalMessage,
  videoUrl,
  includeAcademy,
  schedulerUrl,
}) => {
  const to = ticket?.requester?.email;
  if (!to) return { ok: false, reason: 'no_recipient' };
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';
  const subject = `Xololo${
    ticket.requester?.businessName ? ` · ${ticket.requester.businessName}` : ''
  }`;
  const htmlInner = buildOutreachHtml({
    ticket,
    consultant,
    personalMessage,
    videoUrl,
    includeAcademy,
    schedulerUrl,
  });
  const html = renderEmailHtml({
    actor: 'seller',
    seller: null,
    title: subject,
    bodyHtml: htmlInner,
    bodyText: null,
    cta: null,
  });

  const bodyText =
    `Hola,\n\n` +
    (personalMessage
      ? personalMessage + '\n\n'
      : `Soy ${consultant.displayName || 'parte de Xololo'}. Te contacto porque creo que te interesa vender en Xololo.\n\n`) +
    (schedulerUrl ? `Agendar videollamada: ${schedulerUrl}\n` : '') +
    (includeAcademy ? `Xololo Academy: ${MARKETPLACE_ROOT_URL}/academia\n` : '') +
    (videoUrl ? `Video: ${videoUrl}\n` : '') +
    `\nUn abrazo,\n${consultant.displayName || consultant.email}\nConsultor · Xololo`;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(
      `[opsConsultorEmail] → ${to} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`
    );
    return { ok: true, sent: false, mode: 'log_only', to };
  }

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
        html,
        text: bodyText,
        reply_to: consultant.email || process.env.EMAIL_REPLY_TO || fromAddress,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[opsConsultorEmail] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[opsConsultorEmail]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

// XOLOLO 2026-12-11 — PR 10: aviso al consultor cuando su prospecto
// convirtió en seller Xololo (signup con email verificado, o marcado
// manual desde OPS). No se dispara cuando el propio consultor hace el
// manual link desde su dashboard (él ya lo sabe).

const MODE_HEADLINE = {
  auto: 'Tu prospecto se registró solo en Xololo',
  manual_admin: 'OPS marcó a tu prospecto como seller Xololo',
};

const sendConvertedNotification = async ({ ticket, consultant, mode = 'auto' }) => {
  const to = consultant?.email;
  if (!to) return { ok: false, reason: 'no_consultant_email' };
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';

  const headline = MODE_HEADLINE[mode] || MODE_HEADLINE.auto;
  const folioShort = (ticket.id || '').slice(0, 8).toUpperCase();
  const prospectName = ticket.requester?.name || 'Tu prospecto';
  const business = ticket.requester?.businessName
    ? ` (${ticket.requester.businessName})`
    : '';
  const subject = `[Xololo CRM] ${prospectName}${business} es seller · ${folioShort}`;
  const dashboardUrl = `${MARKETPLACE_ROOT_URL}/ops/consultor`;
  const sellerIdShort = String(ticket.convertedToSellerId || '').slice(0, 8);

  const htmlInner = `
<p>${esc(headline)}.</p>
<table style="border-collapse:collapse;font-size:14px;margin-top:8px">
  <tr><td style="padding:4px 10px;color:#6b7280">Folio</td><td style="padding:4px 10px"><strong>${esc(folioShort)}</strong></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Prospecto</td><td style="padding:4px 10px"><strong>${esc(prospectName)}</strong></td></tr>
  ${ticket.requester?.businessName ? `<tr><td style="padding:4px 10px;color:#6b7280">Negocio</td><td style="padding:4px 10px">${esc(ticket.requester.businessName)}</td></tr>` : ''}
  ${ticket.requester?.email ? `<tr><td style="padding:4px 10px;color:#6b7280">Email</td><td style="padding:4px 10px"><a href="mailto:${esc(ticket.requester.email)}">${esc(ticket.requester.email)}</a></td></tr>` : ''}
  <tr><td style="padding:4px 10px;color:#6b7280">Seller ID</td><td style="padding:4px 10px"><code>${esc(sellerIdShort)}…</code></td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Registrado</td><td style="padding:4px 10px">${esc(new Date(ticket.convertedAt || Date.now()).toLocaleString('es-MX'))}</td></tr>
</table>
<p style="margin-top:14px">Hora de darle seguimiento para que publique su primer producto. Un empujón ahora vale oro.</p>
<div style="margin-top:14px">
  <a href="${esc(dashboardUrl)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600">Ver mi dashboard</a>
</div>`;

  const html = renderEmailHtml({
    actor: 'seller',
    seller: null,
    title: subject,
    bodyHtml: htmlInner,
    bodyText: null,
    cta: null,
  });

  const bodyText =
    `${headline}.\n\n` +
    `Folio: ${folioShort}\n` +
    `Prospecto: ${prospectName}${business}\n` +
    (ticket.requester?.email ? `Email: ${ticket.requester.email}\n` : '') +
    `Seller ID: ${sellerIdShort}…\n` +
    `Registrado: ${new Date(ticket.convertedAt || Date.now()).toLocaleString('es-MX')}\n\n` +
    `Dashboard: ${dashboardUrl}`;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(
      `[opsConsultorEmail.converted] → ${to} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`
    );
    return { ok: true, sent: false, mode: 'log_only', to };
  }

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
        html,
        text: bodyText,
        reply_to: ticket.requester?.email || process.env.EMAIL_REPLY_TO || fromAddress,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[opsConsultorEmail.converted] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[opsConsultorEmail.converted]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

module.exports = {
  sendProspectOutreach,
  sendConvertedNotification,
};
