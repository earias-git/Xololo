// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 1 backbone.
//
// Gate: la feature SOLO aplica a sellers con plan Starter o
// Empresarial (ADR-007 mirror). casual_reseller NO puede enviar
// presupuestos — su flujo es venta directa de bienes usados y no
// tiene membretado legal.
//
// Espeja PUBLISHABLE_INTERNAL_STATUSES de publicationGate.js. Si el
// seller está en 'past_due' (grace window de ADR-007) sigue pudiendo
// enviar presupuestos: la feature es parte de su suscripción activa.

const { PUBLISHABLE_INTERNAL_STATUSES } = require('./publicationGate');

const SELLER_MODE_CASUAL = 'casual_reseller';

/**
 * Lee del user profile si puede enviar presupuestos.
 *
 * @param {Object} user - Sharetribe user (resultado de sdk.currentUser.show o integration.users.show).
 * @returns {{ allowed: boolean, reason?: string }}
 */
const canSendQuote = user => {
  const profile = user?.attributes?.profile || {};
  const pd = profile.publicData || {};
  const pm = profile.metadata || {};
  const sellerMode = pd.sellerMode || 'store';
  if (sellerMode === SELLER_MODE_CASUAL) {
    return { allowed: false, reason: 'casual_reseller_not_allowed' };
  }
  // xololoSubscription.status vive en el metadata del user — se sincroniza
  // desde Stripe por el webhook (ver stripeBilling.js).
  const sub = pm.xololoSubscription || pd.xololoSubscription || null;
  const status = sub?.status || null;
  if (!status || !PUBLISHABLE_INTERNAL_STATUSES.includes(status)) {
    return { allowed: false, reason: 'subscription_not_active' };
  }
  return { allowed: true };
};

module.exports = { canSendQuote, SELLER_MODE_CASUAL };
