// XOLOLO 2026-12-23 — Aviso a OPS cuando la validación del PAC marca a un
// Negocio en la lista 69-B del SAT (EFOS) o como contribuyente riesgoso.
// El Negocio queda bloqueado para facturar (fiscalOnboarding.connectIssuer)
// hasta que OPS revise.

const { resendPost, OPS_INBOX } = require('./contactEmail');

const ROOT_URL = () =>
  (process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx').replace(/\/$/, '');

const esc = s =>
  String(s == null ? '' : s).replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );

const notifyOpsEfos = async ({ userId, rfc, validation }) => {
  const hits = (validation?.satHits || []).join(', ') || '—';
  const reason =
    validation?.efosValid === false
      ? 'Aparece en la lista 69-B del SAT (EFOS).'
      : 'El SAT lo marca como contribuyente riesgoso.';
  const subject = `Negocio bloqueado para facturar: ${rfc || userId}`;
  const html = `
<p><strong>${esc(
    reason
  )}</strong> Se bloqueó su alta de facturación electrónica hasta que OPS revise.</p>
<table style="border-collapse:collapse;font-size:14px">
  <tr><td style="padding:4px 10px;color:#6b7280">RFC</td><td style="padding:4px 10px">${esc(
    rfc || '—'
  )}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Usuario</td><td style="padding:4px 10px">${esc(
    userId
  )}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Listas SAT</td><td style="padding:4px 10px">${esc(
    hits
  )}</td></tr>
</table>
<p style="margin-top:14px">Revisar en <a href="${ROOT_URL()}/ops/users">${ROOT_URL()}/ops/users</a>.</p>`;
  const bodyText = `${reason} RFC ${rfc || '—'} · usuario ${userId} · listas ${hits}.`;
  return resendPost({ to: OPS_INBOX, subject, html, bodyText, actor: 'seller' });
};

module.exports = { notifyOpsEfos };
