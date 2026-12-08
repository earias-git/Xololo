// XOLOLO 2026-12-08 — Enviar Presupuesto: email HTML "hoja membretada".
//
// Reusa Resend + renderEmailHtml (mismo patrón que teamInviteEmail) para
// enviar el presupuesto al buyer con una tabla legible de items + totales
// + link al presupuesto vivo. mailto no soporta HTML — este endpoint sí.
//
// Si RESEND_API_KEY no está, cae a log-only (no rompe el flujo del seller).

const { renderEmailHtml } = require('./notifications/emailTemplates');

const RESEND_URL = 'https://api.resend.com/emails';

const MARKETPLACE_ROOT_URL = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const formatMxn = subunits => {
  const n = Number(subunits) / 100;
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
  }).format(safe);
};

const esc = s =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const deliveryLabel = method => {
  switch (method) {
    case 'pickup':
      return 'Recoger con el vendedor';
    case 'localDelivery':
      return 'Entrega local';
    case 'skydropxCarrier':
      return 'Paquetería (Skydropx, se cotiza al checkout)';
    case 'freight':
      return 'Carga especializada / flete';
    default:
      return method || '—';
  }
};

// Mismo motor cliente: unit × qty, con descuento por item, luego descuento
// general. Snapshot ya trae unitPriceSubUnits con tier aplicado.
const computeTotals = quote => {
  let subtotal = 0;
  const lines = (quote.items || []).map(it => {
    const unit = Number(it.snapshot?.unitPriceSubUnits || 0);
    const qty = Math.max(1, Number(it.quantity) || 1);
    let lineTotal = unit * qty;
    const d = it.itemDiscount;
    if (d?.kind === 'percentage' && d.value > 0) {
      lineTotal = Math.round(lineTotal * (1 - Number(d.value) / 100));
    } else if (d?.kind === 'fixed_mxn_subunits' && d.value > 0) {
      lineTotal = Math.max(0, lineTotal - Number(d.value));
    }
    subtotal += lineTotal;
    return { unit, qty, lineTotal };
  });
  let total = subtotal;
  let generalDiscountAmount = 0;
  const gd = quote.generalDiscount;
  if (gd?.kind === 'percentage' && gd.value > 0) {
    generalDiscountAmount = Math.round(total * (Number(gd.value) / 100));
    total -= generalDiscountAmount;
  } else if (gd?.kind === 'fixed_mxn_subunits' && gd.value > 0) {
    generalDiscountAmount = Math.min(total, Number(gd.value));
    total -= generalDiscountAmount;
  }
  return { subtotal, total, generalDiscountAmount, lines };
};

const buildQuoteHtml = ({ quote, publicUrl, sellerName }) => {
  const totals = computeTotals(quote);
  const folio = (quote.id || '').slice(0, 8).toUpperCase();
  const buyerFirst = (quote.buyerMeta?.name || '').split(/\s+/)[0] || '';
  const greeting = quote.notes
    ? esc(quote.notes.trim())
    : `Hola${buyerFirst ? ' ' + esc(buyerFirst) : ''}, te compartimos el presupuesto que preparamos para ti.`;

  const itemsRows = (quote.items || [])
    .map((it, idx) => {
      const line = totals.lines[idx] || {};
      const title = esc(it.snapshot?.title || 'Producto');
      const slug = it.snapshot?.slug || 'listing';
      const href = `${MARKETPLACE_ROOT_URL}/l/${encodeURIComponent(slug)}/${encodeURIComponent(
        it.listingId
      )}`;
      const d = it.itemDiscount;
      const discLabel = d
        ? d.kind === 'percentage'
          ? `-${d.value}%`
          : `-${formatMxn(d.value)}`
        : '—';
      return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;">
            <a href="${href}" style="color:#111827;text-decoration:none;font-weight:500">${title}</a>
          </td>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${line.qty}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${formatMxn(line.unit)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;">${discLabel}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #e5e7eb;text-align:right;"><strong>${formatMxn(line.lineTotal)}</strong></td>
        </tr>`;
    })
    .join('');

  const deliveryLine =
    quote.delivery?.method === 'skydropxCarrier'
      ? `${deliveryLabel(quote.delivery.method)}`
      : quote.delivery?.priceSubunits
      ? `${deliveryLabel(quote.delivery?.method)} · ${formatMxn(quote.delivery.priceSubunits)}`
      : deliveryLabel(quote.delivery?.method);

  const vigenciaLine = `Vigencia: ${quote.ttlDays} días (válido hasta ${new Date(
    quote.expiresAt
  ).toLocaleDateString('es-MX', { day: '2-digit', month: 'long', year: 'numeric' })}).`;

  return `
    <p style="white-space:pre-line;margin:0 0 16px;">${greeting}</p>

    <p style="margin:0 0 4px;color:#6b7280;font-size:13px;">
      Presupuesto <strong style="color:#111827">#${folio}</strong>${
    sellerName ? ' · ' + esc(sellerName) : ''
  }
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;font-size:14px;">
      <thead>
        <tr style="background:#f9fafb;">
          <th align="left" style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;font-weight:600;">Descripción</th>
          <th align="right" style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;font-weight:600;">Cant.</th>
          <th align="right" style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;font-weight:600;">Precio</th>
          <th align="right" style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;font-weight:600;">Desc.</th>
          <th align="right" style="padding:8px 10px;border-bottom:1px solid #e5e7eb;color:#374151;font-weight:600;">Subtotal</th>
        </tr>
      </thead>
      <tbody>${itemsRows}</tbody>
    </table>

    ${(() => {
      const shippingSub =
        quote.delivery?.method === 'localDelivery' || quote.delivery?.method === 'freight'
          ? Number(quote.delivery?.priceSubunits) || 0
          : 0;
      const shippingToQuote = quote.delivery?.method === 'skydropxCarrier';
      const grandTotal = totals.total + shippingSub;
      return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;font-size:14px;">
      <tr>
        <td style="padding:4px 10px;color:#6b7280;">Subtotal</td>
        <td align="right" style="padding:4px 10px;">${formatMxn(totals.subtotal)}</td>
      </tr>
      ${
        totals.generalDiscountAmount > 0
          ? `<tr><td style="padding:4px 10px;color:#6b7280;">Descuento general</td><td align="right" style="padding:4px 10px;">-${formatMxn(
              totals.generalDiscountAmount
            )}</td></tr>`
          : ''
      }
      <tr>
        <td style="padding:4px 10px;color:#6b7280;">Envío (${esc(deliveryLabel(quote.delivery?.method))})</td>
        <td align="right" style="padding:4px 10px;">${
          shippingToQuote ? 'Por cotizar' : shippingSub > 0 ? formatMxn(shippingSub) : 'Gratis'
        }</td>
      </tr>
      <tr>
        <td style="padding:8px 10px;border-top:2px solid #111827;font-weight:700;">Total${
          shippingToQuote ? ' (sin envío)' : ''
        }</td>
        <td align="right" style="padding:8px 10px;border-top:2px solid #111827;font-weight:700;">${formatMxn(
          grandTotal
        )}</td>
      </tr>
    </table>

    ${
      shippingToQuote
        ? `<p style="margin:0 0 6px;font-size:12px;color:#6b7280;">* El costo de paquetería se cotiza al pasar al checkout con tu dirección.</p>`
        : ''
    }`;
    })()}

    ${
      quote.conditions
        ? `<div style="margin:16px 0;padding:12px 14px;background:#fffbeb;border-left:3px solid #f59e0b;border-radius:4px;font-size:13px;white-space:pre-line;">${esc(
            quote.conditions.trim()
          )}<br/><br/><strong>${vigenciaLine}</strong></div>`
        : `<p style="margin:12px 0;padding:10px 14px;background:#f9fafb;border-radius:4px;font-size:13px;"><strong>${vigenciaLine}</strong></p>`
    }

    <p style="margin:16px 0;font-size:13px;color:#059669;">
      🛡️ <strong>Al comprar vía Xololo tu compra es segura:</strong> el pago queda retenido hasta que confirmes la recepción.
    </p>
  `;
};

/**
 * Envía el presupuesto por email. Nunca lanza — devuelve
 * { ok, sent, mode?, reason? }.
 */
const sendQuoteEmail = async ({ quote, sellerName }) => {
  const to = quote?.buyerMeta?.email;
  if (!to) return { ok: false, reason: 'no_recipient' };

  const folio = (quote.id || '').slice(0, 8).toUpperCase();
  const subject = `Tu presupuesto Xololo #${folio}`;
  const publicUrl = `${MARKETPLACE_ROOT_URL}/presupuesto/${quote.token}`;

  const bodyHtml = buildQuoteHtml({ quote, publicUrl, sellerName });
  const bodyText =
    `${quote.notes || 'Hola, te compartimos el presupuesto que preparamos para ti.'}\n\n` +
    `Presupuesto #${folio}\nTotal: aproximado (ver detalle).\n\n` +
    `Revísalo y acéptalo aquí: ${publicUrl}`;
  const cta = { label: 'Ver y aceptar presupuesto', href: publicUrl };

  const apiKey = process.env.RESEND_API_KEY;
  const fromName = process.env.EMAIL_FROM_NAME || 'Xololo';
  const fromAddress = process.env.EMAIL_FROM_ADDRESS || 'noreply@xololo.mx';
  const replyTo = process.env.EMAIL_REPLY_TO || fromAddress;

  if (!apiKey) {
    // eslint-disable-next-line no-console
    console.log(`[quoteEmail] → ${to} · "${subject}" (LOG ONLY, sin RESEND_API_KEY)`);
    return { ok: true, sent: false, mode: 'log_only', to };
  }

  const html = renderEmailHtml({
    actor: 'buyer',
    seller: sellerName ? { displayName: sellerName } : null,
    title: subject,
    bodyHtml,
    bodyText,
    cta,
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
        html,
        reply_to: replyTo,
      }),
    });
    if (!res.ok) {
      // eslint-disable-next-line no-console
      console.warn(`[quoteEmail] resend status ${res.status}`);
      return { ok: false, reason: 'resend_failed', status: res.status };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, sent: true, id: data.id };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[quoteEmail]', e?.message);
    return { ok: false, reason: 'network_error' };
  }
};

module.exports = { sendQuoteEmail };
