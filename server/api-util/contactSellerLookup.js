// XOLOLO 2026-12-15 — Xololo CRM PR 16a — lookup del requester en Sharetribe.
//
// Cuando entra un ticket a /contacto, hacemos best-effort para ver si
// ese email ya corresponde a un seller existente. Si matchea, el ticket
// guarda un snapshot de `linkedSeller` para que el OPS y el consultor
// vean el badge "SELLER" y puedan abrir su 360.
//
// Falla soft: si la lookup revienta (red, SDK, rate), devolvemos null y
// el ticket queda como lead normal. Nunca bloqueamos el submit.

const { getIntegrationSdk } = require('./integrationSdk');

// Mapa shape Sharetribe → snapshot plano. Lo guardamos como leaf data
// en el ticket para no depender de refrescos del SDK después.
const toSellerSnapshot = user => {
  if (!user?.id?.uuid) return null;
  const profile = user.attributes?.profile || {};
  const publicData = profile.publicData || {};
  const metadata = profile.metadata || {};
  const subscription = metadata.xololoSubscription || metadata.subscription || null;
  const verified = publicData.xololoVerified;
  const isVerified =
    verified === true || (verified && typeof verified === 'object' && verified.active === true);
  return {
    userId: user.id.uuid,
    displayName: profile.displayName || null,
    sellerMode: publicData.sellerMode || 'store',
    verified: !!isVerified,
    subscription: subscription
      ? {
          status: subscription.status || null,
          tier: subscription.tier || null,
          // XOLOLO 2026-12-15 — PR 16c follow-up: necesitamos plan
          // (billing cycle) separado del tier para detectar la
          // oportunidad "pasar a anual".
          plan: subscription.plan || null,
          currentPeriodEnd: subscription.currentPeriodEnd || null,
        }
      : null,
    snapshotAt: new Date().toISOString(),
  };
};

/**
 * Busca un seller existente por email. Devuelve el snapshot o null.
 * Nunca lanza — captura todos los errores y loguea.
 */
const lookupSellerByEmail = async email => {
  try {
    if (!email) return null;
    const clean = String(email).trim().toLowerCase();
    if (!clean) return null;
    const isdk = getIntegrationSdk();
    if (!isdk) return null;
    const resp = await isdk.users.query({ email: clean });
    const user = resp?.data?.data?.[0];
    return toSellerSnapshot(user);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[contactSellerLookup]', e?.message);
    return null;
  }
};

module.exports = {
  lookupSellerByEmail,
  toSellerSnapshot,
};
