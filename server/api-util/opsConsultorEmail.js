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

module.exports = {
  sendProspectOutreach,
};
