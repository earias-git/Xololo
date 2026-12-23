// XOLOLO 2026-12-23 — Verificación y parseo de webhooks de Gigstack.
//
// Firma (https://docs.gigstack.io/guides/webhooks):
//   Headers  Webhook-Id, Webhook-Timestamp (segundos), Webhook-Signature
//            "v1,<base64>" (puede traer varias separadas por espacio
//            durante una rotación de secreto).
//   Firmado  `${id}.${timestamp}.${rawBody}` con HMAC-SHA256, usando el
//            secreto completo `whsec_…` como llave.
// Solo aceptamos este esquema. El legado `X-Gigstack-Signature` aplica a
// eventos SAT y de lotes, que no consumimos.

const crypto = require('crypto');

const TOLERANCE_SECONDS = 300;

const header = (headers, name) => {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') return headers.get(name);
  const key = Object.keys(headers).find(k => k.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
};

const verifyGigstackSignature = ({ rawBody, headers, secret, nowSeconds }) => {
  if (!secret) return { ok: false, reason: 'missing_secret' };
  const id = header(headers, 'webhook-id');
  const timestamp = header(headers, 'webhook-timestamp');
  const signature = header(headers, 'webhook-signature');
  if (!id || !timestamp || !signature) return { ok: false, reason: 'missing_headers' };

  const ts = Number(timestamp);
  const now = nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > TOLERANCE_SECONDS) {
    return { ok: false, reason: 'stale_timestamp' };
  }

  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
  const expected = Buffer.from(
    crypto
      .createHmac('sha256', secret)
      .update(`${id}.${timestamp}.`)
      .update(body)
      .digest('base64')
  );
  const match = String(signature)
    .split(' ')
    .some(part => {
      const sig = Buffer.from(part.split(',').pop() || '');
      return sig.length === expected.length && crypto.timingSafeEqual(sig, expected);
    });
  return match ? { ok: true, id } : { ok: false, reason: 'signature_mismatch' };
};

// Normaliza el cuerpo v2 `{ id, type, created, livemode, data: { object } }`
// y el v1 `{ event, team, livemode, data }` a un mismo shape.
const parseGigstackEvent = rawBody => {
  const text = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody ?? '');
  const body = JSON.parse(text);
  return {
    id: body.id || null,
    type: body.type || body.event || null,
    created: body.created || null,
    livemode: body.livemode === true,
    team: body.team || body.data?.object?.team || null,
    object: body.data?.object ?? body.data ?? null,
  };
};

module.exports = { verifyGigstackSignature, parseGigstackEvent, TOLERANCE_SECONDS };
