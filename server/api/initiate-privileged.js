const crypto = require('crypto');
const sharetribeSdk = require('sharetribe-flex-sdk');
const { transactionLineItems } = require('../api-util/lineItems');
const { verifyRateSignature } = require('../api-util/skydropx');
const { isUserSuspended, getSuspensionSummary } = require('../api-util/userSuspension');
// XOLOLO 2026-12-08 — Enviar Presupuesto PR 4.
// Si el buyer llega con ?quote=TOKEN, cargamos el quote de R2, verificamos
// que pertenece a este seller + buyer, y el motor computa el descuento
// server-side (nunca confía en el cliente).
const { getQuoteByToken, updateQuote } = require('../api-util/quotesStorage');
const { maybeExpire } = require('../api-util/quotesSchema');
const { computeQuoteDiscountSubunits } = require('../api-util/quotesDiscount');

// XOLOLO: código de entrega de 6 dígitos.
// Se genera al momento del initiate REAL de una transacción cuyo
// método requiere confirmación presencial (pickup, localDelivery,
// freight). NUNCA en speculative (evita gasto y filtrar códigos a un
// buyer que aún no completa el checkout).
// crypto.randomInt es criptográficamente seguro; el rango 100000-999999
// da exactamente 6 dígitos.
const generateDeliveryCode = () => String(crypto.randomInt(100000, 1000000));
const buildDeliveryCodeShape = () => ({
  code: generateDeliveryCode(),
  revealedAt: null,
  verifiedAt: null,
  attempts: 0,
  blockedAt: null,
});
const { isIntentionToMakeOffer } = require('../api-util/negotiation');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const {
  isWithholdingEnabled,
  appendWithholdingLineItems,
  saveWithholdingSnapshot,
} = require('../api-util/withholdingLineItems');
const {
  getSdk,
  getTrustedSdk,
  handleError,
  serialize,
  fetchCommission,
} = require('../api-util/sdk');

const { Money } = sharetribeSdk.types;

// XOLOLO: include=author es crítico para que
// relationships.author.data.id venga populado — sin él la validación
// same-seller de multi-item cart (Cart.5) falla con undefined ===
// undefined, tirando cart_cross_seller aunque en realidad ambos
// listings son del mismo seller. Bug real encontrado en producción
// con 2 productos del mismo seller.
const listingPromise = (sdk, id) =>
  sdk.listings.show({
    id,
    include: ['author'],
    // XOLOLO task #42: traer publicData del author para gate de suspensión.
    // El SDK normal no expone metadata, pero sí publicData — por eso
    // la suspensión se espeja a publicData.xololoSuspended (ver
    // server/api-util/userSuspension.js).
    'fields.user': ['profile.publicData', 'profile.displayName'],
  });

const getFullOrderData = (orderData, bodyParams, currency) => {
  const { offerInSubunits } = orderData || {};
  const transitionName = bodyParams.transition;

  return isIntentionToMakeOffer(offerInSubunits, transitionName)
    ? {
        ...orderData,
        ...bodyParams.params,
        currency,
        offer: new Money(offerInSubunits, currency),
      }
    : { ...orderData, ...bodyParams.params };
};

const getMetadata = (orderData, transition) => {
  const { actor, offerInSubunits } = orderData || {};
  // NOTE: for now, the actor is always "provider".
  const hasActor = ['provider', 'customer'].includes(actor);
  const by = hasActor ? actor : null;

  return isIntentionToMakeOffer(offerInSubunits, transition)
    ? {
        metadata: {
          offers: [
            {
              offerInSubunits,
              by,
              transition,
            },
          ],
        },
      }
    : {};
};

// XOLOLO: construye el objeto xololoShipping que se persiste en
// transaction.protectedData. Server-side es la única fuente de verdad —
// leemos shippingPricingMode y sellerCoversShipping del listing (no del
// cliente) y guardamos solo lo necesario para Fase D (generación de
// guías, tracking, código de recolección).
//
// La estructura:
//   {
//     mode: 'carrier' | 'flat' | 'pickup' | 'none',
//     sellerCoversShipping: bool,
//     rate: {id, carrier, carrierCode, service, serviceCode, total,
//            currency, days} | null,   ← solo si carrier con selección
//     quotationId: string | null,
//   }
const buildXololoShipping = (listing, orderData, { isSpeculative } = {}) => {
  const publicData = listing?.attributes?.publicData || {};
  const deliveryMethod = orderData?.deliveryMethod;
  const shippingPricingMode = publicData.shippingPricingMode;
  const sellerCoversShipping = !!publicData.sellerCoversShipping;

  // XOLOLO Envíos v2: derivamos el método efectivo con la misma
  // lógica de default que server/api-util/lineItems.js — si el
  // listing tiene métodos v2 habilitados y el buyer no eligió uno,
  // usamos el primero habilitado. Esto evita divergencia entre el
  // shape guardado en protectedData.xololoShipping y el shipping-fee
  // real del breakdown.
  const {
    getShippingMethodsFromListing: getMethodsV2,
    METHOD_PICKUP: MP,
    METHOD_LOCAL_DELIVERY: ML,
    METHOD_SKYDROPX: MS,
    METHOD_FREIGHT: MF,
  } = require('../api-util/xololoShippingMethods');
  const methodsV2 = getMethodsV2(listing);
  const enabledV2 = [
    methodsV2.pickup.enabled ? MP : null,
    methodsV2.localDelivery.enabled ? ML : null,
    methodsV2.skydropxCarrier.enabled ? MS : null,
    methodsV2.freight.enabled ? MF : null,
  ].filter(Boolean);
  const requestedV2 = orderData?.selectedShippingMethod;
  const selectedV2 =
    enabledV2.length > 0 ? (enabledV2.includes(requestedV2) ? requestedV2 : enabledV2[0]) : null;
  if (selectedV2 === 'pickup') {
    return {
      mode: 'pickup',
      version: 'v2',
      sellerCoversShipping: false,
      rate: null,
      quotationId: null,
      deliveryCode: isSpeculative ? null : buildDeliveryCodeShape(),
    };
  }
  if (selectedV2 === 'localDelivery') {
    return {
      mode: 'localDelivery',
      version: 'v2',
      sellerCoversShipping: false,
      rate: null,
      quotationId: null,
      // El costo ya está en el line-item/shipping-fee generado por lineItems.js.
      zoneDescription: publicData?.xololoShippingMethods?.localDelivery?.zoneDescription || '',
      // Mismo código de 6 dígitos que pickup — el buyer lo muestra al
      // seller o chofer cuando llega a su domicilio.
      deliveryCode: isSpeculative ? null : buildDeliveryCodeShape(),
    };
  }
  if (selectedV2 === 'skydropxCarrier') {
    // Skydropx v2: mismo shape que el 'carrier' legacy pero marcado
    // v2 para futura diferenciación. El rate viene de
    // orderData.selectedShippingRate (el buyer eligió una paquetería
    // en el ShippingRateSelector). Fulfillment (generate-shipping-guide)
    // usa esta info para generar la etiqueta.
    const rate = orderData?.selectedShippingRate;
    // XOLOLO 2026-10-27: HMAC guard contra manipulación del total en
    // devtools. Si el rate llega con signature, DEBE validar; si no,
    // dejamos pasar (clientes viejos sin firmar) pero logueamos.
    if (rate?.signature) {
      // XOLOLO 2026-11-10: lee quotationId de orderData.shippingQuotationId
      // (field dedicado, flujo nuevo) o de rate.quotationId (embebido en
      // el rate, workaround contra race condition del form). Si cliente
      // viejo no envió ninguno, cae a undefined y HMAC no valida — ese
      // caso devuelve el reason puntual para debug.
      const quotationId = orderData?.shippingQuotationId || rate?.quotationId;
      const check = verifyRateSignature(rate, quotationId);
      if (!check.valid) {
        const err = new Error('invalid_shipping_rate_signature');
        err.statusCode = 400;
        err.reason = check.reason;
        // eslint-disable-next-line no-console
        console.warn('[initiate-privileged] rate signature rejected:', check.reason, {
          rateId: rate.id,
          quotationId,
          quotationIdFromOrderData: orderData?.shippingQuotationId,
          quotationIdFromRate: rate?.quotationId,
        });
        throw err;
      }
    } else if (rate) {
      // eslint-disable-next-line no-console
      console.warn('[initiate-privileged] rate sin firma HMAC — cliente viejo?', {
        rateId: rate.id,
      });
    }
    const persistedRate = rate
      ? {
          id: rate.id,
          carrier: rate.carrier,
          carrierCode: rate.carrierCode,
          service: rate.service,
          serviceCode: rate.serviceCode,
          total: Number(rate.total),
          currency: rate.currency || 'MXN',
          days: rate.days ?? null,
          // XOLOLO Fase 2: decisión SOS del buyer.
          insuranceAccepted: !!rate.insuranceAccepted,
          insuranceCost: Number(rate.insuranceCostReal) || 0,
          noInsuranceConsent: !!rate.noInsuranceConsent,
          sosDecisionAt: new Date().toISOString(),
          // XOLOLO Junta 2026-10-26: carrier sin recolección en domicilio.
          dropoffOnly: !!rate.dropoffOnly,
          // Desglose público (post-margen) para 2 líneas en breakdown.
          insuranceTotalPublic: Number(rate.insuranceTotalPublic) || 0,
          shippingFeePublic: Number(rate.shippingFeePublic) || Number(rate.total) || 0,
        }
      : null;
    return {
      mode: 'carrier',
      version: 'v2',
      sellerCoversShipping: !!methodsV2.skydropxCarrier.sellerCoversShipping,
      rate: persistedRate,
      quotationId: orderData?.shippingQuotationId || null,
    };
  }
  if (selectedV2 === 'freight') {
    return {
      mode: 'freight',
      version: 'v2',
      sellerCoversShipping: false,
      rate: null,
      quotationId: null,
      // Flag clave: el seller debe cotizar y el buyer autorizar (Fase 2).
      // El dashboard del seller filtra por este flag para mostrar el CTA
      // "Cotizar envío para este pedido". El buyer verá "envío pendiente
      // de cotización" en el detalle del pedido.
      quotePending: true,
      quotedAmount: null,
      quotedAt: null,
      buyerAuthorizedAt: null,
      // Freight también usa código de 6 dígitos al entregar. Se genera
      // desde el initiate para no ramificar la lógica, aunque no se
      // "revele" al buyer hasta que autorice el pago del envío.
      deliveryCode: isSpeculative ? null : buildDeliveryCodeShape(),
    };
  }

  if (deliveryMethod === 'pickup') {
    // XOLOLO legacy: en el initiate REAL generamos el código para que
    // el buyer lo vea al confirmar la orden. En speculative dejamos
    // deliveryCode como null (no queremos generar códigos por cada
    // recálculo de breakdown; solo persiste el que va a la transacción
    // final). Este branch es para listings sin v2 shape (fallback).
    return {
      mode: 'pickup',
      sellerCoversShipping: false,
      rate: null,
      quotationId: null,
      deliveryCode: isSpeculative ? null : buildDeliveryCodeShape(),
    };
  }
  if (deliveryMethod !== 'shipping') {
    return { mode: 'none', sellerCoversShipping: false, rate: null, quotationId: null };
  }
  if (shippingPricingMode === 'carrier') {
    const rate = orderData?.selectedShippingRate;
    // XOLOLO 2026-10-27: HMAC guard (legacy carrier flow).
    if (rate?.signature) {
      // XOLOLO 2026-11-10: fallback a rate.quotationId si no viene aparte.
      const quotationId = orderData?.shippingQuotationId || rate?.quotationId;
      const check = verifyRateSignature(rate, quotationId);
      if (!check.valid) {
        const err = new Error('invalid_shipping_rate_signature');
        err.statusCode = 400;
        err.reason = check.reason;
        // eslint-disable-next-line no-console
        console.warn('[initiate-privileged] rate signature rejected (legacy):', check.reason, {
          rateId: rate.id,
          quotationId,
          quotationIdFromOrderData: orderData?.shippingQuotationId,
          quotationIdFromRate: rate?.quotationId,
        });
        throw err;
      }
    } else if (rate) {
      // eslint-disable-next-line no-console
      console.warn('[initiate-privileged] rate legacy sin firma HMAC', { rateId: rate.id });
    }
    const persistedRate = rate
      ? {
          id: rate.id,
          carrier: rate.carrier,
          carrierCode: rate.carrierCode,
          service: rate.service,
          serviceCode: rate.serviceCode,
          total: Number(rate.total),
          currency: rate.currency || 'MXN',
          days: rate.days ?? null,
          // XOLOLO Fase 2: decisión SOS del buyer (misma forma que v2).
          insuranceAccepted: !!rate.insuranceAccepted,
          insuranceCost: Number(rate.insuranceCostReal) || 0,
          noInsuranceConsent: !!rate.noInsuranceConsent,
          sosDecisionAt: new Date().toISOString(),
          dropoffOnly: !!rate.dropoffOnly,
          insuranceTotalPublic: Number(rate.insuranceTotalPublic) || 0,
          shippingFeePublic: Number(rate.shippingFeePublic) || Number(rate.total) || 0,
        }
      : null;
    return {
      mode: 'carrier',
      sellerCoversShipping,
      rate: persistedRate,
      quotationId: orderData?.shippingQuotationId || null,
    };
  }
  return {
    mode: 'flat',
    sellerCoversShipping: false,
    rate: null,
    quotationId: null,
  };
};

// XOLOLO Cart.5: extrae y valida additionalCartItems de orderData.
// Devuelve [{listingId, quantity}] limpio; ignora entradas inválidas.
// El listingId primario NO puede repetirse aquí (se filtra).
const sanitizeAdditionalCartItems = (orderData, primaryListingId) => {
  const raw = Array.isArray(orderData?.additionalCartItems) ? orderData.additionalCartItems : [];
  const seen = new Set([primaryListingId]);
  const cleaned = [];
  for (const it of raw) {
    const id = it?.listingId;
    const qty = Number(it?.quantity);
    if (!id || !Number.isInteger(qty) || qty <= 0) continue;
    if (seen.has(id)) continue; // dedupe + evita duplicar primario
    seen.add(id);
    cleaned.push({ listingId: id, quantity: qty });
  }
  return cleaned;
};

module.exports = (req, res) => {
  const { isSpeculative, orderData, bodyParams, queryParams } = req.body || {};
  const transitionName = bodyParams.transition;
  const sdk = getSdk(req, res);
  let lineItems = null;
  let metadataMaybe = {};
  let xololoShipping = null;
  let xololoCart = null;
  // XOLOLO 2026-12-08 — snapshot del quote aceptado (si aplica)
  let xololoQuoteSnapshot = null;
  // XOLOLO 2026-12-23 — foto de la retención ISR/IVA (ADR-011).
  let withholdingSnapshot = null;

  const primaryListingId = bodyParams?.params?.listingId;
  const additionalCartRaw = sanitizeAdditionalCartItems(orderData, primaryListingId);

  // XOLOLO 2026-12-08 — Enviar Presupuesto: si viene token, lo cargamos
  // en paralelo. El fetch devuelve null si no existe/expiró — manejamos
  // más abajo.
  const quoteToken = orderData?.xololoQuoteToken || null;

  Promise.all([
    listingPromise(sdk, primaryListingId),
    ...additionalCartRaw.map(x => listingPromise(sdk, x.listingId)),
    fetchCommission(sdk),
    // XOLOLO task #42: necesitamos el currentUser para el gate de
    // suspensión del buyer. publicData.xololoSuspended es visible al
    // propio user vía el SDK normal.
    sdk.currentUser.show({ 'fields.user': ['profile.publicData'] }).catch(() => null),
    quoteToken ? getQuoteByToken(quoteToken).catch(() => null) : Promise.resolve(null),
  ])
    .then(responses => {
      const nExtra = additionalCartRaw.length;
      const showListingResponse = responses[0];
      const additionalResponses = responses.slice(1, 1 + nExtra);
      const fetchAssetsResponse = responses[1 + nExtra];
      const currentUserResponse = responses[2 + nExtra];
      const quoteFromR2 = responses[3 + nExtra] || null;
      const currentUser = currentUserResponse?.data?.data || null;

      // XOLOLO task #42: gate de suspensión del BUYER.
      if (currentUser && isUserSuspended(currentUser)) {
        const sum = getSuspensionSummary(currentUser);
        const err = new Error('buyer_suspended');
        err.status = 403;
        err.statusText = 'Your account is temporarily suspended';
        err.data = { reason: sum?.reason || null, since: sum?.at || null };
        throw err;
      }

      const listing = showListingResponse.data.data;
      const additionalListings = additionalResponses.map(r => r.data.data);
      const commissionAsset = fetchAssetsResponse.data.data[0];

      // XOLOLO task #42: gate de suspensión del seller. El `included`
      // trae al author (user entity) con publicData — si el flag
      // publicData.xololoSuspended.active=true, bloqueamos la
      // transacción con 403. OPS puede levantar la suspensión y la
      // compra fluye en el siguiente intento.
      const includedUsers = [
        ...(showListingResponse.data.included || []),
        ...additionalResponses.flatMap(r => r.data.included || []),
      ].filter(i => i.type === 'user');
      const primaryAuthorIdForGate = listing.relationships?.author?.data?.id?.uuid;
      const authorEntity = includedUsers.find(u => u.id?.uuid === primaryAuthorIdForGate);
      if (authorEntity && isUserSuspended(authorEntity)) {
        const sum = getSuspensionSummary(authorEntity);
        const err = new Error('seller_suspended');
        err.status = 403;
        err.statusText = 'Seller is temporarily unavailable';
        err.data = {
          sellerId: primaryAuthorIdForGate,
          reason: sum?.reason || null,
          since: sum?.at || null,
        };
        throw err;
      }

      // XOLOLO Cart.5: validar que todos los items adicionales sean del
      // mismo seller que el primario. Multi-seller cart NO se soporta
      // en v1 (ver docs/LOGISTICS_V1.md §1).
      const primaryAuthorId = listing.relationships?.author?.data?.id?.uuid;
      const additionalCartItems = additionalListings.map((l, i) => {
        const authorId = l.relationships?.author?.data?.id?.uuid;
        if (!primaryAuthorId || authorId !== primaryAuthorId) {
          const err = new Error('cart_cross_seller');
          err.status = 400;
          err.statusText =
            'Additional cart items must belong to the same seller as the primary listing';
          err.data = { primaryListingId, offendingListingId: l.id?.uuid };
          throw err;
        }
        return { listing: l, quantity: additionalCartRaw[i].quantity };
      });

      const currency = listing.attributes.price?.currency || orderData.currency;
      const { providerCommission, customerCommission } =
        commissionAsset?.type === 'jsonAsset' ? commissionAsset.attributes.data : {};

      // XOLOLO 2026-12-08 — Enviar Presupuesto PR 4.
      // Si el buyer trae ?quote=TOKEN y el quote existe, verificamos
      // que (a) pertenezca a este seller, (b) no esté revocado/expirado,
      // (c) el buyer sea quien lo aceptó (o sea el aceptante potencial
      //     cuando aún está en 'sent'/'viewed'/'accepted').
      // Si pasa el gate → computamos discount server-side (fuente de
      // verdad) y lo inyectamos como orderData.xololoQuoteDiscountSubunits.
      // Si falla → ignoramos el token (checkout sigue sin descuento,
      // no rompemos la compra).
      let xololoQuoteDiscountSubunits = 0;
      if (quoteFromR2) {
        const q = maybeExpire(quoteFromR2);
        const buyerIdNow = currentUser?.id?.uuid || null;
        const sellerOk = q.sellerId === primaryAuthorId;
        const statusOk = q.status !== 'revoked' && q.status !== 'expired';
        const buyerOk = !q.acceptedBy || !buyerIdNow || q.acceptedBy === buyerIdNow;
        if (sellerOk && statusOk && buyerOk) {
          // Construye listingsById del cart primario + adicionales.
          const listingsById = { [listing.id.uuid]: listing };
          for (const l of additionalListings) {
            if (l?.id?.uuid) listingsById[l.id.uuid] = l;
          }
          xololoQuoteDiscountSubunits = computeQuoteDiscountSubunits({
            items: q.items,
            generalDiscount: q.generalDiscount,
            listingsById,
          });
          xololoQuoteSnapshot = {
            id: q.id,
            token: q.token,
            discountSubunits: xololoQuoteDiscountSubunits,
            acceptedAt: q.acceptedAt || null,
          };
        }
      }

      // XOLOLO 2026-12-08 — si el quote tiene delivery.method + priceSubunits
      // (localDelivery o freight), forzamos el método + precio del quote al
      // checkout. Para skydropxCarrier dejamos que el buyer siga cotizando
      // en el shipping selector (las dims del quote son solo informativas).
      const quoteDelivery = quoteFromR2 && xololoQuoteSnapshot ? quoteFromR2.delivery : null;
      const quoteShippingOverride =
        quoteDelivery &&
        (quoteDelivery.method === 'localDelivery' || quoteDelivery.method === 'freight') &&
        Number.isInteger(Number(quoteDelivery.priceSubunits))
          ? {
              method: quoteDelivery.method,
              priceSubunits: Number(quoteDelivery.priceSubunits),
            }
          : null;
      const quoteMethodForceMaybe = quoteDelivery?.method
        ? {
            selectedShippingMethod: quoteDelivery.method,
            deliveryMethod: quoteDelivery.method === 'pickup' ? 'pickup' : 'shipping',
          }
        : {};

      const fullOrderData = {
        ...getFullOrderData(orderData, bodyParams, currency),
        additionalCartItems,
        xololoQuoteDiscountSubunits,
        ...(quoteShippingOverride ? { xololoQuoteShippingOverride: quoteShippingOverride } : {}),
        ...quoteMethodForceMaybe,
      };

      // XOLOLO Nov 2026: pasar authorPublicData para que lineItems
      // sepa si el seller es casual_reseller y aplicar la comisión
      // escalonada 6/4/2 encima del cargo administrativo plano.
      const authorPublicDataForFees = authorEntity?.attributes?.profile?.publicData || null;

      lineItems = transactionLineItems(
        listing,
        fullOrderData,
        providerCommission,
        customerCommission,
        authorPublicDataForFees
      );
      metadataMaybe = getMetadata(orderData, transitionName);
      // XOLOLO: construimos el snapshot de shipping desde publicData del
      // listing + rate elegida por el buyer. Se persiste en protectedData
      // para que Fase D (fulfillment) tenga la info completa sin re-leer
      // el listing (que puede cambiar entre initiate y capture).
      xololoShipping = buildXololoShipping(listing, orderData, { isSpeculative });

      // XOLOLO Cart.5: snapshot del carrito en protectedData. Guardamos
      // solo la info mínima para que fulfillment sepa qué extras se
      // vendieron sin re-consultar los listings (que pueden mutar).
      // Cart.6 usará esta info para agregar peso/dimensiones al cotizar
      // la guía Skydropx real y para decrementar stock de cada extra.
      xololoCart =
        additionalCartItems.length > 0
          ? {
              items: additionalCartItems.map(({ listing: l, quantity: q }) => {
                const pd = l.attributes.publicData || {};
                // XOLOLO PR 2 ADR-008 cálculo: snapshot también de
                // itemsPerBox + boxWeightGrams del listing v2 para que
                // generate-shipping-guide expanda a cajas reales.
                const skV2 = pd.xololoShippingMethods?.skydropxCarrier || {};
                return {
                  listingId: l.id.uuid,
                  title: l.attributes.title,
                  quantity: q,
                  priceInSubunits: l.attributes.price.amount,
                  currency: l.attributes.price.currency,
                  // XOLOLO Cart.6: peso/dims del listing snapshoteados aquí
                  // para que generate-shipping-guide agregue parcels sin
                  // re-consultar los listings (que pueden haberse despublicado
                  // o cambiado de dimensiones entre initiate y fulfillment).
                  weightGrams: skV2.weightGrams ?? pd.weightGrams ?? null,
                  dimensionLengthCm: skV2.dimensionLengthCm ?? pd.dimensionLengthCm ?? null,
                  dimensionWidthCm: skV2.dimensionWidthCm ?? pd.dimensionWidthCm ?? null,
                  dimensionHeightCm: skV2.dimensionHeightCm ?? pd.dimensionHeightCm ?? null,
                  itemsPerBox: skV2.itemsPerBox ?? null,
                  boxWeightGrams: skV2.boxWeightGrams ?? 0,
                };
              }),
            }
          : null;

      // XOLOLO 2026-12-23 — retención ISR/IVA de plataforma (ADR-011):
      // partidas negativas solo para el Negocio, descontadas del depósito.
      // Apagado hasta el registro ante el SAT; la cotización (speculative)
      // solo la ve el Cliente, así que no consulta al Negocio.
      if (isSpeculative || !isWithholdingEnabled()) {
        return getTrustedSdk(req);
      }
      return appendWithholdingLineItems({
        isdk: getIntegrationSdk(),
        lineItems,
        listing,
        additionalListings,
        currency,
      }).then(result => {
        lineItems = result.lineItems;
        withholdingSnapshot = result.snapshot;
        return getTrustedSdk(req);
      });
    })
    .then(trustedSdk => {
      const { params } = bodyParams;
      // Merge xololoShipping y xololoCart en el protectedData existente.
      // El buyer puede haber mandado sus propios campos ahí (ej.
      // shippingDetails recipient info) — los preservamos, solo
      // agregamos/pisamos las keys de Xololo.
      const mergedProtectedData = {
        ...(params?.protectedData || {}),
        xololoShipping,
        ...(xololoCart ? { xololoCart } : {}),
        ...(xololoQuoteSnapshot ? { xololoQuote: xololoQuoteSnapshot } : {}),
      };

      // Add lineItems to the body params
      const body = {
        ...bodyParams,
        params: {
          ...params,
          protectedData: mergedProtectedData,
          lineItems,
          ...metadataMaybe,
        },
      };

      if (isSpeculative) {
        return trustedSdk.transactions.initiateSpeculative(body, queryParams);
      }
      return trustedSdk.transactions.initiate(body, queryParams).then(apiResponse => {
        if (withholdingSnapshot) {
          saveWithholdingSnapshot({
            isdk: getIntegrationSdk(),
            txId: apiResponse?.data?.data?.id,
            snapshot: withholdingSnapshot,
          });
        }
        return apiResponse;
      });
    })
    .then(apiResponse => {
      const { status, statusText, data } = apiResponse;
      res
        .status(status)
        .set('Content-Type', 'application/transit+json')
        .send(
          serialize({
            status,
            statusText,
            data,
          })
        )
        .end();
    })
    .catch(e => {
      handleError(res, e);
    });
};
