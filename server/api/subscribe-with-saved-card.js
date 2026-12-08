// XOLOLO 2026-12-08 — Suscribir al seller reusando la tarjeta que ya
// guardó en "Formas de pago" (Sharetribe stripeCustomer), sin pasar
// por Stripe Checkout Session.
//
// Flujo:
//   1. Lee Sharetribe stripeCustomer + defaultPaymentMethod del seller
//      → obtenemos el stripePaymentMethodId (pm_...).
//   2. Lo attacha al cliente Xololo billing (mismo Stripe account —
//      ver stripeBilling.js).
//   3. Crea la subscription con default_payment_method y
//      payment_behavior='default_incomplete' + expand
//      latest_invoice.payment_intent.
//   4. Si PaymentIntent requires_action → devuelve client_secret
//      para que el browser confirme 3DS con Stripe.js.
//   5. Si succeeded → persiste el metadata (vía
//      syncSubscriptionMetadata) y devuelve ok.
//
// Contrato:
//   POST /api/subscribe-with-saved-card
//   Body: { plan: 'annual'|'monthly', tier: 'starter'|'enterprise' }
//   200 → { status: 'succeeded' | 'requires_action',
//           clientSecret?, subscriptionId }
//   400 → { error: 'invalid_plan' | 'invalid_tier' }
//   401 → { error: 'unauthorized' }
//   404 → { error: 'no_saved_method' }  (el browser cae al Checkout Session)
//   409 → { error: 'already_subscribed' | 'cancel_starter_first' }
//   500 → { error: 'stripe_billing_missing' | 'internal' }

const { getSdk } = require('../api-util/sdk');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const {
  getStripeBilling,
  resolvePricesByLookupKeys,
  getOrCreateStripeCustomer,
  syncSubscriptionMetadata,
} = require('../api-util/stripeBilling');
const {
  PLANS,
  ONBOARDING_FEE,
  ENTERPRISE_PLANS,
  ENTERPRISE_SEATS,
} = require('../api-util/billingPlans');

// Lee el PaymentMethod id guardado del seller a través del SDK normal.
// Sharetribe expone stripeCustomer.defaultPaymentMethod como relationship
// con el id del pm_... en attributes.stripePaymentMethodId.
const readSavedPaymentMethodId = async sdk => {
  try {
    const resp = await sdk.currentUser.show({
      include: ['stripeCustomer.defaultPaymentMethod'],
    });
    const included = resp?.data?.included || [];
    const pm = included.find(i => i.type === 'stripePaymentMethod');
    return pm?.attributes?.stripePaymentMethodId || null;
  } catch (_e) {
    return null;
  }
};

module.exports = async (req, res) => {
  const plan = String(req.body?.plan || '').trim();
  const tier = String(req.body?.tier || 'starter').trim();
  if (!PLANS[plan]) return res.status(400).json({ error: 'invalid_plan' });
  if (!['starter', 'enterprise'].includes(tier)) {
    return res.status(400).json({ error: 'invalid_tier' });
  }

  let currentUser;
  const sdk = getSdk(req, res);
  try {
    const uResp = await sdk.currentUser.show();
    currentUser = uResp.data.data;
  } catch (_e) {
    return res.status(401).json({ error: 'unauthorized' });
  }

  const stripe = getStripeBilling();
  if (!stripe) return res.status(500).json({ error: 'stripe_billing_missing' });

  const isdk = getIntegrationSdk();
  if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });

  const sellerId = currentUser.id.uuid;

  try {
    // 1. Gate: ya está suscrito?
    const existingResp = await isdk.users.show({ id: sellerId });
    const existingSub =
      existingResp.data.data.attributes?.profile?.metadata?.xololoSubscription || {};
    if (existingSub.status === 'active' && existingSub.tier !== 'enterprise') {
      if (tier === 'enterprise') {
        return res.status(409).json({
          error: 'cancel_starter_first',
          hint: 'Pausa tu suscripción Starter antes de hacer upgrade a Empresarial.',
        });
      }
      return res.status(409).json({ error: 'already_subscribed' });
    }
    if (existingSub.status === 'active' && existingSub.tier === 'enterprise') {
      return res.status(409).json({ error: 'already_subscribed' });
    }

    // 2. ¿Hay tarjeta guardada?
    const savedPmId = await readSavedPaymentMethodId(sdk);
    if (!savedPmId) {
      // El browser cae al Checkout Session clásico.
      return res.status(404).json({ error: 'no_saved_method' });
    }

    // 3. Resolver Prices (mismo motor que create-subscription-checkout).
    const planKey =
      tier === 'enterprise'
        ? plan === 'annual'
          ? ENTERPRISE_PLANS.enterprise_annual.lookupKey
          : ENTERPRISE_PLANS.enterprise_monthly.lookupKey
        : PLANS[plan].lookupKey;
    const seatKey =
      tier === 'enterprise'
        ? plan === 'annual'
          ? ENTERPRISE_SEATS.enterprise_annual.lookupKey
          : ENTERPRISE_SEATS.enterprise_monthly.lookupKey
        : null;
    const lookupKeysToFetch = [planKey, ONBOARDING_FEE.lookupKey];
    if (seatKey) lookupKeysToFetch.push(seatKey);
    const prices = await resolvePricesByLookupKeys(stripe, lookupKeysToFetch);
    const planPrice = prices[planKey];
    const onboardingPrice = prices[ONBOARDING_FEE.lookupKey];
    const seatPrice = seatKey ? prices[seatKey] : null;
    if (!planPrice || !onboardingPrice || (seatKey && !seatPrice)) {
      // eslint-disable-next-line no-console
      console.error('[subscribe-with-saved-card] Prices faltan en Stripe');
      return res.status(500).json({ error: 'prices_not_configured' });
    }

    // 4. Customer Xololo billing (crea o reutiliza).
    const profile = currentUser.attributes.profile || {};
    const email = currentUser.attributes.email;
    const name =
      profile.displayName || `${profile.firstName || ''} ${profile.lastName || ''}`.trim();
    const xololoCustomerId = await getOrCreateStripeCustomer({
      stripe,
      isdk,
      sellerId,
      email,
      name,
    });

    // 5. Attach pm al customer Xololo + set como default (idempotente —
    // si ya estaba attacheado Stripe devuelve 400 'resource_already_exists'
    // que atrapamos silenciosamente).
    try {
      await stripe.paymentMethods.attach(savedPmId, { customer: xololoCustomerId });
    } catch (e) {
      if (e?.code !== 'resource_already_exists' && e?.statusCode !== 400) {
        throw e;
      }
    }
    await stripe.customers.update(xololoCustomerId, {
      invoice_settings: { default_payment_method: savedPmId },
    });

    // 6. Construir la subscription.
    const onboardingAlreadyPaid = existingSub.onboardingFeePaid === true;
    const items = [{ price: planPrice.id, quantity: 1 }];
    if (!onboardingAlreadyPaid) {
      items.push({ price: onboardingPrice.id, quantity: 1 });
    }
    const metadata = {
      xololoSellerId: sellerId,
      xololoPlan: plan,
      xololoTier: tier,
      xololoSeatPriceId: seatPrice?.id || '',
      xololoOnboardingIncluded: String(!onboardingAlreadyPaid),
    };

    const subscription = await stripe.subscriptions.create({
      customer: xololoCustomerId,
      items,
      default_payment_method: savedPmId,
      payment_behavior: 'default_incomplete',
      payment_settings: { save_default_payment_method: 'on_subscription' },
      expand: ['latest_invoice.payment_intent'],
      metadata,
    });

    const pi = subscription.latest_invoice?.payment_intent;
    const piStatus = pi?.status;

    if (piStatus === 'requires_action' || piStatus === 'requires_source_action') {
      // Browser debe disparar stripe.confirmCardPayment(clientSecret).
      // Al terminar, el browser llama /api/seller-subscription con el
      // subscription.id para sincronizar metadata.
      return res.json({
        status: 'requires_action',
        clientSecret: pi.client_secret,
        subscriptionId: subscription.id,
      });
    }

    if (piStatus === 'succeeded' || subscription.status === 'active') {
      // Sincroniza metadata en Sharetribe para que el gate de publicación
      // y el UI reflejen el estado activo.
      const extra = { tier };
      if (!onboardingAlreadyPaid) extra.onboardingFeePaid = true;
      if (tier === 'enterprise') {
        extra.seatPriceId = seatPrice?.id || null;
        extra.seatsExtraPaid = 0;
      }
      await syncSubscriptionMetadata({ isdk, sellerId, subscription, plan, extra });
      return res.json({
        status: 'succeeded',
        subscriptionId: subscription.id,
      });
    }

    // Caso raro: incomplete sin PI (ej. requiere método adicional)
    return res.status(502).json({
      error: 'subscription_incomplete',
      status: subscription.status,
      piStatus: piStatus || null,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[subscribe-with-saved-card] error:', e?.message, e?.code);
    // Si el cobro falla por la tarjeta (expiró, sin fondos), devolvemos
    // info útil para que el browser muestre un mensaje claro y ofrezca
    // caer a Checkout Session.
    if (e?.type === 'StripeCardError') {
      return res.status(402).json({
        error: 'card_declined',
        code: e.code || null,
        message: e.message || null,
      });
    }
    return res.status(500).json({ error: 'internal' });
  }
};
