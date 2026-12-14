// XOLOLO 2026-12-14 — email de bienvenida + confirmación para
// operadores de rol consultor_xololo. Resend; log_only si no hay
// RESEND_API_KEY.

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

const buildHtml = ({ operator, confirmUrl }) => {
  const first = (operator.name || '').split(/\s+/)[0] || '';
  return `
<p>Hola${first ? ' ' + esc(first) : ''},</p>
<p>¡Bienvenid@ al equipo de consultores Xololo! Te damos acceso al CRM para que atiendas a prospectos y sellers desde el panel de operaciones.</p>

<h3 style="margin-top:22px;margin-bottom:6px;font-size:16px">1. Confirma tu cuenta</h3>
<p>Confirma tu email con este botón para activar tu acceso. El link vence en 7 días.</p>
<div style="margin:14px 0">
  <a href="${esc(confirmUrl)}" style="display:inline-block;padding:12px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600">Confirmar mi cuenta</a>
</div>
<p style="font-size:12px;color:#6b7280">O copia este enlace: <a href="${esc(confirmUrl)}" style="color:#2563eb;word-break:break-all">${esc(confirmUrl)}</a></p>

<h3 style="margin-top:22px;margin-bottom:6px;font-size:16px">2. Entra al panel</h3>
<p>Después de confirmar, entra a <a href="${MARKETPLACE_ROOT_URL}/ops" style="color:#2563eb">${MARKETPLACE_ROOT_URL}/ops</a> con tu email <strong>${esc(operator.email)}</strong> y la contraseña que te compartieron por canal seguro.</p>

<h3 style="margin-top:22px;margin-bottom:6px;font-size:16px">3. Primeros pasos en el CRM</h3>
<p>Una vez dentro verás el card <strong>"Mi dashboard de consultor"</strong>. Ahí vive tu CRM: prospectos, sellers que trajiste, outreach por email/WhatsApp, y métricas de conversión.</p>
<p>Léelo antes del primer lead: <a href="https://docs.google.com/document/d/1cKvuMpi8C0txeF_SNVjQOd854oZHkPMMSjWahpRXxjQ/edit" style="color:#2563eb">Pre-manual del Consultor</a> (está en el Google Drive de Xololo, pide acceso si no puedes abrirlo).</p>

<p style="margin-top:22px;color:#6b7280;font-size:12px">Si no esperabas este correo, ignóralo — el link no se puede usar sin tu contraseña.</p>
<p style="color:#374151">Cualquier duda, responde este correo.</p>
<p style="color:#374151">Equipo Xololo</p>
`;
};

const sendOperatorWelcomeEmail = async ({ operator, token }) => {
  if (!operator?.email) return { ok: false, reason: 'no_recipient' };
  if (!token) return { ok: false, reason: 'no_token' };
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';
  const subject = 'Bienvenid@ a Xololo · Confirma tu acceso al CRM';
  const confirmUrl = `${MARKETPLACE_ROOT_URL}/ops/confirmar/${encodeURIComponent(token)}`;
  const inner = buildHtml({ operator, confirmUrl });

  const html = renderEmailHtml({
    actor: 'seller',
    seller: null,
    title: subject,
    bodyHtml: inner,
    bodyText: null,
    cta: null,
  });

  const bodyText =
    `Hola ${operator.name},\n\n` +
    `Bienvenid@ al equipo de consultores Xololo.\n\n` +
    `1. Confirma tu cuenta (link vence en 7 días):\n${confirmUrl}\n\n` +
    `2. Entra al panel: ${MARKETPLACE_ROOT_URL}/ops con tu email ${operator.email} y la contraseña que te compartieron.\n\n` +
    `3. Pre-manual del Consultor: https://docs.google.com/document/d/1cKvuMpi8C0txeF_SNVjQOd854oZHkPMMSjWahpRXxjQ/edit\n\n` +
    `Si no esperabas este correo, ignóralo.\nEquipo Xololo`;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(
      `[operatorConfirmEmail] → ${operator.email} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`
    );
    return { ok: true, sent: false, mode: 'log_only' };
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
        to: operator.email,
        subject,
        html,
        text: bodyText,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[operatorConfirmEmail] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[operatorConfirmEmail]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

module.exports = {
  sendOperatorWelcomeEmail,
};
