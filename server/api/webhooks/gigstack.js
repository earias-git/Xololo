// XOLOLO 2026-12-23 — Webhook receiver de Gigstack.
//
//   POST /api/webhooks/gigstack   (body RAW, firma Webhook-Signature)
//   200 → { ok: true, processed, type, duplicate?, ignored? }
//   400 → { error: 'invalid_signature' | 'invalid_json' }
//   503 → { error: 'webhook_not_configured' }  (falta GIGSTACK_WEBHOOK_SECRET)
//
// Gigstack reintenta hasta 16 veces en 408/429/5xx, así que cada handler
// debe ser idempotente; además descartamos Webhook-Id ya vistos en este
// proceso.
//
// Modo: un webhook puede recibir eventos de prueba y de producción. Solo
// procesamos los del modo esperado (GIGSTACK_LIVEMODE=true|false; por
// default, producción en NODE_ENV=production) para que un evento de
// prueba nunca toque datos reales.

const { getIntegrationSdk } = require('../../api-util/integrationSdk');
const {
  verifyGigstackSignature,
  parseGigstackEvent,
} = require('../../api-util/billing/gigstackWebhook');
const { markIssuerSatReady } = require('../../api-util/fiscalOnboarding');
const { markReceiptStamped } = require('../../api-util/orderReceipts');

const HANDLERS = {
  'teams.sat.completed': event => markIssuerSatReady({ isdk: getIntegrationSdk(), event }),
  'receipt.completed': event => markReceiptStamped({ isdk: getIntegrationSdk(), event }),
};

const expectedLivemode = () =>
  process.env.GIGSTACK_LIVEMODE
    ? process.env.GIGSTACK_LIVEMODE === 'true'
    : process.env.NODE_ENV === 'production';

const SEEN_LIMIT = 1000;
const seen = new Set();
const remember = id => {
  seen.add(id);
  if (seen.size > SEEN_LIMIT) seen.delete(seen.values().next().value);
};

const gigstackWebhook = async (req, res) => {
  const secret = process.env.GIGSTACK_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ error: 'webhook_not_configured' });

  const check = verifyGigstackSignature({ rawBody: req.body, headers: req.headers, secret });
  if (!check.ok) {
    // eslint-disable-next-line no-console
    console.warn('[gigstack.webhook] firma inválida', check.reason);
    return res.status(400).json({ error: 'invalid_signature' });
  }

  let event;
  try {
    event = parseGigstackEvent(req.body);
  } catch (e) {
    return res.status(400).json({ error: 'invalid_json' });
  }

  if (seen.has(check.id)) {
    return res.status(200).json({ ok: true, processed: false, duplicate: true, type: event.type });
  }

  if (event.livemode !== expectedLivemode()) {
    remember(check.id);
    return res
      .status(200)
      .json({ ok: true, processed: false, ignored: 'livemode', type: event.type });
  }

  const handler = HANDLERS[event.type];
  if (!handler) {
    remember(check.id);
    return res.status(200).json({ ok: true, processed: false, type: event.type });
  }

  try {
    await handler(event);
    remember(check.id);
    return res.status(200).json({ ok: true, processed: true, type: event.type });
  } catch (e) {
    // 500 → Gigstack reintenta.
    // eslint-disable-next-line no-console
    console.error('[gigstack.webhook] handler falló', event.type, e?.message);
    return res.status(500).json({ error: 'handler_failed' });
  }
};

module.exports = gigstackWebhook;
module.exports.HANDLERS = HANDLERS;
module.exports._resetSeenForTests = () => seen.clear();
