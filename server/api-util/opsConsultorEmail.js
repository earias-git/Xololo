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

// XOLOLO 2026-12-14 — outreach ya no usa renderEmailHtml (template de
// marca que Gmail clasifica como promo). El otro mail de este archivo
// (convertido → asignado) sí lo usa, por eso se re-importa cuando hace falta.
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

// XOLOLO 2026-12-14 — outreach rediseñado para evitar carpeta "Promociones" de Gmail.
// Se quita el wrapper transaccional (header "Powered by Xololo" + footer "compra segura"),
// se eliminan botones CTA de colores (triggers de promo) y se reemplazan por links
// de texto subrayados. Estilo: correo personal escrito por el consultor desde su cuenta.
const textLink = ({ href, label }) =>
  `<a href="${esc(href)}" style="color:#1f4ed8;text-decoration:underline">${esc(label)}</a>`;

const buildOutreachHtml = ({
  ticket,
  consultant,
  personalMessage,
  videoUrl,
  includeAcademy,
  schedulerUrl,
}) => {
  const first = (ticket.requester?.name || '').split(/\s+/)[0] || '';
  const introPersonal = personalMessage
    ? paragraphs(personalMessage)
    : `<p>Soy ${esc(
        consultant.displayName || 'parte del equipo Xololo'
      )}, consultor en Xololo. Te escribo porque creo que lo que vendes encaja bien con nuestro marketplace mexicano, y me gustaría platicarte cómo funciona para vendedores.</p>`;

  const linkLines = [];
  if (schedulerUrl) {
    linkLines.push(
      `<p style="margin:6px 0">· Si quieres platicarlo en video, puedes agendar un horario aquí: ${textLink(
        { href: schedulerUrl, label: schedulerUrl }
      )}</p>`
    );
  }
  if (includeAcademy) {
    linkLines.push(
      `<p style="margin:6px 0">· Hay un recurso introductorio en nuestra academia: ${textLink(
        { href: `${MARKETPLACE_ROOT_URL}/academia`, label: `${MARKETPLACE_ROOT_URL}/academia` }
      )}</p>`
    );
  }
  if (videoUrl) {
    linkLines.push(
      `<p style="margin:6px 0">· También te mando este video corto de presentación: ${textLink(
        { href: videoUrl, label: videoUrl }
      )}</p>`
    );
  }
  const linksHtml = linkLines.length ? linkLines.join('\n') : '';

  return `
<p>Hola${first ? ' ' + esc(first) : ''},</p>
${introPersonal}
${linksHtml}
<p>Si tienes dudas responde este correo — me llega directo.</p>
<p>Saludos,<br/>
${esc(consultant.displayName || consultant.email)}</p>
`;
};

// Envoltorio HTML mínimo — sin tablas de layout, sin header/footer de marca.
// Gmail trata este patrón como correo personal, no promocional.
const wrapPlainEmail = ({ bodyHtml, consultantName }) => `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
  </head>
  <body style="margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;color:#111;line-height:1.5;background:#fff">
    <div style="max-width:560px;margin:0 auto">
      ${bodyHtml}
    </div>
  </body>
</html>`;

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
  // XOLOLO 2026-12-14 — de-promo: el from usa el nombre del consultor
  // para que Gmail lo lea como mensaje personal, no de marca. Address
  // sigue siendo noreply@xololo.mx porque SPF/DKIM está firmado ahí.
  const fromName = consultant?.displayName || process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';
  // Subject personal; evitamos palabras de marketing como "Xololo" en
  // mayúscula al inicio, brackets, emojis, "promo", "descuento", "gratis",
  // nombre del negocio como título.
  const firstName = (ticket.requester?.name || '').split(/\s+/)[0] || '';
  const subject = firstName
    ? `Hola ${firstName}, quería platicarte algo`
    : 'Platiquemos un momento';
  const htmlInner = buildOutreachHtml({
    ticket,
    consultant,
    personalMessage,
    videoUrl,
    includeAcademy,
    schedulerUrl,
  });
  const html = wrapPlainEmail({
    bodyHtml: htmlInner,
    consultantName: consultant?.displayName || consultant?.email,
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

// XOLOLO 2026-12-15 — PR 16b: aviso al consultor cuando el super admin le
// asigna un seller a su cartera (manual assignment desde /ops/users).
const sendSellerAssignedNotification = async ({
  consultant,
  seller,
  assignedBy,
  previousConsultantId,
}) => {
  const to = consultant?.email;
  if (!to) return { ok: false, reason: 'no_consultant_email' };
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';

  const sellerName = seller?.displayName || seller?.email || 'Un seller';
  const sellerIdShort = String(seller?.userId || '').slice(0, 8);
  const action = previousConsultantId ? 'movido a tu cartera' : 'asignado a tu cartera';
  const subject = `[Xololo CRM] ${sellerName} ${action}`;
  const dashboardUrl = `${MARKETPLACE_ROOT_URL}/ops/consultor`;
  const seller360Url = seller?.userId
    ? `${MARKETPLACE_ROOT_URL}/ops/users?user=${encodeURIComponent(seller.userId)}`
    : null;

  const tierLabel =
    seller?.subscription?.tier ||
    seller?.subscription?.status ||
    (seller?.sellerMode === 'casual_reseller' ? 'Casual' : 'Sin plan activo');

  const htmlInner = `
<p>Hola ${esc((consultant?.displayName || '').split(/\s+/)[0] || 'consultor')},</p>
<p>${esc(previousConsultantId
    ? `Se movió un seller a tu cartera desde otro consultor.`
    : `Tienes un nuevo seller en tu cartera.`)} A partir de ahora los tickets que abra entran directo a ti.</p>
<table style="border-collapse:collapse;font-size:14px;margin-top:8px">
  <tr><td style="padding:4px 10px;color:#6b7280">Seller</td><td style="padding:4px 10px"><strong>${esc(sellerName)}</strong></td></tr>
  ${seller?.email ? `<tr><td style="padding:4px 10px;color:#6b7280">Email</td><td style="padding:4px 10px">${esc(seller.email)}</td></tr>` : ''}
  <tr><td style="padding:4px 10px;color:#6b7280">Tipo</td><td style="padding:4px 10px">${esc(seller?.sellerMode === 'casual_reseller' ? 'Vendedor casual' : 'Seller / tienda')}${seller?.verified ? ' · ✓ Verified' : ''}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Plan</td><td style="padding:4px 10px">${esc(tierLabel)}</td></tr>
  <tr><td style="padding:4px 10px;color:#6b7280">Seller ID</td><td style="padding:4px 10px"><code>${esc(sellerIdShort)}…</code></td></tr>
  ${assignedBy ? `<tr><td style="padding:4px 10px;color:#6b7280">Asignado por</td><td style="padding:4px 10px">${esc(assignedBy)}</td></tr>` : ''}
</table>
<p style="margin-top:14px">Buen momento para presentarte con una llamada corta: pregunta cómo le va con la plataforma, si necesita ayuda publicando o con pagos. Es una oportunidad de pre-renovación.</p>
<div style="margin-top:14px">
  ${seller360Url ? `<a href="${esc(seller360Url)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600;margin-right:8px">Ver 360 del seller</a>` : ''}
  <a href="${esc(dashboardUrl)}" style="display:inline-block;padding:10px 18px;background:#fff;color:#2563eb;border:1px solid #2563eb;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600">Mi cartera</a>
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
    `${previousConsultantId ? 'Se movió un seller a tu cartera' : 'Nuevo seller en tu cartera'}.\n\n` +
    `Seller: ${sellerName}\n` +
    (seller?.email ? `Email: ${seller.email}\n` : '') +
    `Tipo: ${seller?.sellerMode === 'casual_reseller' ? 'casual' : 'seller'}${seller?.verified ? ' · Verified' : ''}\n` +
    `Plan: ${tierLabel}\n` +
    (assignedBy ? `Asignado por: ${assignedBy}\n` : '') +
    `\nMi cartera: ${dashboardUrl}\n` +
    (seller360Url ? `360 del seller: ${seller360Url}\n` : '');

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(
      `[opsConsultorEmail.sellerAssigned] → ${to} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`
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
        reply_to: process.env.EMAIL_REPLY_TO || fromAddress,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[opsConsultorEmail.sellerAssigned] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[opsConsultorEmail.sellerAssigned]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

// XOLOLO 2026-12-15 — PR 16c: digest semanal al consultor con sus
// oportunidades agrupadas por tipo (pre-renovación + upsell tags).
const TAG_HINT = {
  casual_to_plan: '🥛 SM ocasional — suena a volumen pa plan Starter',
  monthly_to_annual: '📆 Paga mensual — convertir a anual',
  starter_to_enterprise: '🚀 Starter activo — upgrade a Empresarial',
};
const BAND_HINT = {
  past_due: '⚠️ Vencido · atrasado',
  expired: '⚠️ Plan vencido',
  due_soon: '🔥 Vence en <14 días',
  upcoming: '🟡 Vence en 15–30 días',
};

const sendConsultantWeeklyDigest = async ({ consultant, opportunities, portfolioTotal }) => {
  const to = consultant?.email;
  if (!to) return { ok: false, reason: 'no_consultant_email' };
  if (!opportunities?.length) return { ok: false, reason: 'no_opportunities' };
  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';

  const first = (consultant?.displayName || '').split(/\s+/)[0] || 'consultor';
  const subject = `Tu digest semanal · ${opportunities.length} oportunidad${opportunities.length === 1 ? '' : 'es'} en tu cartera`;
  const portfolioUrl = `${MARKETPLACE_ROOT_URL}/ops/consultor`;

  const rows = opportunities
    .slice(0, 30)
    .map(o => {
      const s = o.snapshot || {};
      const r = o.renewal || {};
      const sellerName = esc(s.displayName || o.sellerUserId.slice(0, 8));
      const sellerLink = `${MARKETPLACE_ROOT_URL}/ops/users?user=${encodeURIComponent(o.sellerUserId)}`;
      const bandCell = BAND_HINT[r.band] || '';
      const tagsCell = (r.opportunityTags || [])
        .map(t => TAG_HINT[t] || t)
        .join('<br/>');
      const contactCell = r.daysSinceLastTicket == null
        ? 'sin contacto'
        : r.daysSinceLastTicket === 0
        ? 'hoy'
        : `hace ${r.daysSinceLastTicket}d`;
      return `<tr>
        <td style="padding:6px 10px;border-bottom:1px solid #f1f5f9"><a href="${esc(sellerLink)}">${sellerName}</a><br/><span style="font-size:11px;color:#6b7280">${esc(s.email || '')}</span></td>
        <td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;font-size:12px">${bandCell}${bandCell && tagsCell ? '<br/>' : ''}${tagsCell}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#6b7280">${contactCell}</td>
      </tr>`;
    })
    .join('');

  const htmlInner = `
<p>Hola ${esc(first)},</p>
<p>Este es tu resumen semanal de la cartera. Tienes <strong>${opportunities.length} oportunidad${opportunities.length === 1 ? '' : 'es'}</strong> ${portfolioTotal ? `en una cartera de ${portfolioTotal} sellers` : ''}. Un call corto esta semana puede desbloquear renovaciones y upsell.</p>
<table style="border-collapse:collapse;font-size:14px;width:100%;margin-top:12px">
  <thead>
    <tr style="background:#f9fafb">
      <th style="text-align:left;padding:8px 10px;border-bottom:1px solid #e5e7eb">Seller</th>
      <th style="text-align:left;padding:8px 10px;border-bottom:1px solid #e5e7eb">Oportunidad</th>
      <th style="text-align:left;padding:8px 10px;border-bottom:1px solid #e5e7eb">Último contacto</th>
    </tr>
  </thead>
  <tbody>${rows}</tbody>
</table>
${opportunities.length > 30 ? `<p style="margin-top:8px;color:#6b7280;font-size:13px">… y ${opportunities.length - 30} más en tu cartera.</p>` : ''}
<div style="margin-top:18px">
  <a href="${esc(portfolioUrl)}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600">Abrir mi cartera</a>
</div>
<p style="margin-top:16px;color:#6b7280;font-size:12px">Te lo mandamos los lunes. Si no quieres recibirlo avisa a tu lead o deshabilita <code>CONSULTANT_WEEKLY_DIGEST_ENABLED</code> en el servidor.</p>
`;

  const html = renderEmailHtml({
    actor: 'seller',
    seller: null,
    title: subject,
    bodyHtml: htmlInner,
    bodyText: null,
    cta: null,
  });

  const bodyText =
    `Digest semanal · ${opportunities.length} oportunidades\n\n` +
    opportunities
      .slice(0, 30)
      .map(o => {
        const s = o.snapshot || {};
        const r = o.renewal || {};
        const parts = [
          s.displayName || o.sellerUserId.slice(0, 8),
          BAND_HINT[r.band] || '',
          ...(r.opportunityTags || []).map(t => TAG_HINT[t] || t),
        ].filter(Boolean);
        return `· ${parts.join(' · ')}`;
      })
      .join('\n') +
    `\n\nMi cartera: ${portfolioUrl}`;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(
      `[opsConsultorEmail.weeklyDigest] → ${to} · ${opportunities.length} oportunidades (LOG ONLY)`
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
        reply_to: process.env.EMAIL_REPLY_TO || fromAddress,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[opsConsultorEmail.weeklyDigest] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[opsConsultorEmail.weeklyDigest]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

module.exports = {
  sendProspectOutreach,
  sendConvertedNotification,
  sendSellerAssignedNotification,
  sendConsultantWeeklyDigest,
};
