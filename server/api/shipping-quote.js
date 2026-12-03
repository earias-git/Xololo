// XOLOLO: endpoint que cotiza el envío por paquetería para un listing.
//
// Contrato:
//   POST /api/shipping-quote
//   Body: {
//     listingId,           // uuid del listing
//     destination: {
//       postal_code,        // 5 dígitos
//       area_level1,        // estado (ej. "Veracruz")
//       area_level2,        // municipio (ej. "Xalapa")
//       area_level3,        // colonia (ej. "Centro")
//     }
//   }
//   200 → { rates: [{ id, carrier, service, total, currency, days, ... }], quotationId }
//   400 → { error: 'invalid_request', details }
//   404 → { error: 'listing_not_found' } | { error: 'seller_not_found' }
//   409 → { error: 'origin_not_configured' } — el seller no puso su CP en /account/store
//   409 → { error: 'listing_not_shippable' } — el listing no está en modo carrier
//   422 → { error: 'quote_failed', details } — Skydropx rechazó la cotización
//   500 → { error: 'internal' }
//
// Auth: no requiere auth de buyer (puede cotizarse sin haberse logueado).
// Rate limit: Skydropx tiene 2 req/s por credencial — para v1 no lo
// respetamos aquí porque tráfico será bajo.

const {
  getQuotationRates,
  SkydropxAuthError,
  SkydropxQuoteError,
  SkydropxTimeoutError,
} = require('../api-util/skydropx');
const {
  aggregateParcel,
  aggregateParcelForQuotation,
  parcelDataFromListing,
} = require('../api-util/cartShipping');
const { getIntegrationSdk } = require('../api-util/integrationSdk');

const validateDestination = dest => {
  if (!dest) return 'destination requerido.';
  const { postal_code, area_level1, area_level2, area_level3 } = dest;
  if (!postal_code || !/^\d{5}$/.test(String(postal_code))) {
    return 'destination.postal_code debe ser 5 dígitos.';
  }
  if (!area_level1 || !area_level2 || !area_level3) {
    return 'destination.area_level1/2/3 son requeridos (estado, municipio, colonia).';
  }
  // XOLOLO Junta 2026-10-26: street1 (calle+número) requerida para que
  // Skydropx cotice con dirección completa y aplique zona extendida.
  // Mínimo 3 chars para filtrar basura.
  if (!dest.street1 || String(dest.street1).trim().length < 3) {
    return 'destination.street1 (calle y número) requerida.';
  }
  return null;
};

// XOLOLO Cart.6: sanitiza additionalCartItems del body de shipping-quote.
// Espera [{listingId, quantity}]; filtra inválidos y evita duplicar el primary.
const sanitizeAdditionalCartItems = (raw, primaryListingId) => {
  if (!Array.isArray(raw)) return [];
  const seen = new Set([primaryListingId]);
  const cleaned = [];
  for (const it of raw) {
    const id = it?.listingId;
    const qty = Number(it?.quantity);
    if (!id || !Number.isInteger(qty) || qty <= 0) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    cleaned.push({ listingId: id, quantity: qty });
  }
  return cleaned;
};

// XOLOLO Fase 2: umbral mínimo del valor declarado para habilitar la
// opción de SOS Protección. Debajo de esto no vale la pena cotizar el
// seguro (1% de poco es poco y suma UI noise).
const INSURANCE_MIN_DECLARED_VALUE_MXN = 500;

module.exports = async (req, res) => {
  try {
    const {
      listingId,
      destination,
      additionalCartItems: rawAdditional,
      insurance: insuranceFromBody,
    } = req.body || {};

    if (!listingId || typeof listingId !== 'string') {
      return res.status(400).json({ error: 'invalid_request', details: 'listingId requerido.' });
    }
    const destErr = validateDestination(destination);
    if (destErr) {
      return res.status(400).json({ error: 'invalid_request', details: destErr });
    }

    const additionalCartRaw = sanitizeAdditionalCartItems(rawAdditional, listingId);
    const primaryQty = Math.max(1, Number(req.body?.quantity) || 1);

    const sdk = getIntegrationSdk();
    if (!sdk) {
      return res
        .status(500)
        .json({ error: 'internal', details: 'Integration API sin configurar.' });
    }

    // 1) Cargar listing primario con su author, y los adicionales en paralelo.
    let listingResp;
    let additionalResps = [];
    try {
      const promises = [
        sdk.listings.show({ id: listingId, include: ['author'] }),
        // XOLOLO: include=author es necesario para que
        // relationships.author.data.id venga poblado; sin él la
        // validación same-seller de la línea 118 falla siempre porque
        // authorId === undefined !== primaryAuthorId (mismo bug que
        // ya arreglamos en initiate-privileged.js).
        ...additionalCartRaw.map(x => sdk.listings.show({ id: x.listingId, include: ['author'] })),
      ];
      const results = await Promise.all(promises);
      listingResp = results[0];
      additionalResps = results.slice(1);
    } catch (e) {
      if (e.status === 404) return res.status(404).json({ error: 'listing_not_found' });
      throw e;
    }
    const listing = listingResp.data.data;
    const listingPd = listing.attributes.publicData || {};
    const additionalListings = additionalResps.map(r => r.data.data);

    // 2) Validar que el listing primario es cotizable por carrier.
    // Aceptamos legacy (shippingPricingMode==='carrier') y v2
    // (xololoShippingMethods.skydropxCarrier.enabled).
    const isCarrierLegacy =
      listingPd.shippingEnabled && listingPd.shippingPricingMode === 'carrier';
    const isCarrierV2 = listingPd.xololoShippingMethods?.skydropxCarrier?.enabled === true;
    if (!isCarrierLegacy && !isCarrierV2) {
      return res.status(409).json({
        error: 'listing_not_shippable',
        details: 'El listing no está configurado para cotización por paquetería.',
      });
    }

    // 3) Validar mismo seller para todos los items adicionales — no
    // cotizamos multi-seller (política v1). Si el cliente envía items
    // cross-seller los rechazamos con 400 (el CartPage no debería
    // enviarlos, pero validamos por defensa en profundidad).
    const primaryAuthorId = listing.relationships?.author?.data?.id?.uuid;
    for (const l of additionalListings) {
      const authorId = l.relationships?.author?.data?.id?.uuid;
      if (!primaryAuthorId || authorId !== primaryAuthorId) {
        return res.status(400).json({
          error: 'cart_cross_seller',
          details: 'Los items del carrito deben ser del mismo vendedor.',
          offendingListingId: l.id?.uuid,
        });
      }
    }

    // 4) Sacar el CP de origen del seller.
    const authorResp = await sdk.users.show({ id: primaryAuthorId });
    const authorPd = authorResp.data.data.attributes.profile.publicData || {};
    const originPostalCode = authorPd.originPostalCode;
    if (!originPostalCode || !/^\d{5}$/.test(String(originPostalCode))) {
      return res.status(409).json({
        error: 'origin_not_configured',
        details: 'El seller no configuró un código postal de origen válido en /account/store.',
      });
    }

    // 5) Armar el parcel agregado. PR 2 ADR-008 cálculo: ahora respeta
    // itemsPerBox declarado por el seller — si está, el motor expande
    // qty en N cajas reales (no apila N unidades en altura falsa) y
    // luego hace stacking del array de cajas. Si no está declarado,
    // comportamiento clásico. Fallback silencioso a aggregateParcel
    // legacy si el nuevo motor lanza por algún edge case.
    const parcelItems = [
      parcelDataFromListing(listing, primaryQty),
      ...additionalListings.map((l, i) => parcelDataFromListing(l, additionalCartRaw[i].quantity)),
    ];
    let parcel;
    try {
      parcel = aggregateParcelForQuotation(parcelItems);
    } catch (e) {
      // Si la expansión falla (ej. itemsPerBox corrupto), intenta legacy.
      try {
        parcel = aggregateParcel(parcelItems);
      } catch (e2) {
        return res.status(409).json({
          error: 'listing_incomplete',
          details: e2.message,
        });
      }
    }

    // 6) XOLOLO Fase 2: calcular valor declarado para seguro.
    // Suma precios de todos los items (primary × qty + adicionales × qty).
    const primaryUnitPrice = Number(listing.attributes?.price?.amount || 0) / 100;
    const additionalDeclared = additionalListings.reduce((acc, l, i) => {
      const price = Number(l.attributes?.price?.amount || 0) / 100;
      const qty = additionalCartRaw[i]?.quantity || 1;
      return acc + price * qty;
    }, 0);
    const declaredValue = Math.round(primaryUnitPrice * primaryQty + additionalDeclared);

    // XOLOLO Fase 2: decidimos si cotizamos con seguro. Default = false
    // (opt-in del buyer). Si lo pidió pero el valor declarado es muy
    // bajo, downgrade silencioso a false — no vale la pena ofrecer SOS
    // de pesos sueltos.
    const insurance =
      Boolean(insuranceFromBody) && declaredValue >= INSURANCE_MIN_DECLARED_VALUE_MXN;

    // 7) Cotizar en Skydropx.
    // Skydropx requiere area_level1/2/3 en el origen también; usamos placeholders
    // razonables por ahora (el nombre del seller / storefront). En una futura
    // iteración pedimos al seller estos datos en el form del store para más
    // precisión de cotización.
    const { rates, quotationId } = await getQuotationRates({
      from: {
        postal_code: String(originPostalCode),
        area_level1: authorPd.originArea1 || 'México',
        area_level2: authorPd.originArea2 || 'México',
        area_level3: authorPd.originArea3 || 'Centro',
      },
      to: {
        postal_code: String(destination.postal_code),
        area_level1: String(destination.area_level1),
        area_level2: String(destination.area_level2),
        area_level3: String(destination.area_level3),
        // XOLOLO Junta 2026-10-26: dirección completa para zona extendida.
        street1: String(destination.street1 || '').trim(),
        ...(destination.street2 ? { street2: String(destination.street2).trim() } : {}),
        ...(destination.reference ? { reference: String(destination.reference).trim() } : {}),
      },
      parcel,
      // XOLOLO 2026-12-03 PR 4 hotfix: Skydropx cotiza UNA caja
      // representativa (el parcel), y nosotros multiplicamos el
      // rate.total × boxCount para reflejar el precio real de N guías.
      boxCount: Number(parcel?.boxCount) || 1,
      insurance,
      declaredValue,
    });

    return res.json({
      quotationId,
      rates,
      parcel,
      // XOLOLO Fase 2: devolvemos al UI el input para que pueda
      // mostrarle al buyer el umbral y el valor declarado usado.
      declaredValue,
      insurance,
      insuranceMinDeclaredValue: INSURANCE_MIN_DECLARED_VALUE_MXN,
    });
  } catch (e) {
    if (e instanceof SkydropxAuthError) {
      // eslint-disable-next-line no-console
      console.error('shipping-quote SkydropxAuthError:', e.message);
      return res.status(500).json({ error: 'internal' });
    }
    if (e instanceof SkydropxQuoteError) {
      return res.status(422).json({ error: 'quote_failed', details: e.details || e.message });
    }
    if (e instanceof SkydropxTimeoutError) {
      return res.status(504).json({ error: 'quote_timeout', details: e.message });
    }
    // eslint-disable-next-line no-console
    console.error('shipping-quote unexpected error:', e);
    return res.status(500).json({ error: 'internal' });
  }
};
