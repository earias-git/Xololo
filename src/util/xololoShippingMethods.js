// XOLOLO Envíos v2: 3 métodos configurables por listing.
//
// Método      | Costo checkout   | Notas
// ------------|------------------|-----------------------------------------
// pickup      | $0 fijo          | Recolección en el domicilio del seller.
// localDelivery| $XX fijo         | Envío por el seller en una zona local
//                                   definida (texto libre "CDMX Sur", etc.)
// freight     | $0 en checkout   | Buyer paga sólo productos. Se marca
//                                   `shippingQuotePending` en la tx. En Fase
//                                   2 el seller cotiza y el buyer aprueba.
//
// Shape en listing.attributes.publicData.xololoShippingMethods:
//   {
//     pickup:       { enabled: true, instructions?: "…" },
//     localDelivery: { enabled: true, priceSubunits: 5000, zoneDescription: "…" },
//     freight:      { enabled: true },
//   }
//
// Coexistencia con el modelo legacy (deliveryOptions/shippingPricingMode/
// shippingPriceInSubunitsOneItem/sellerCoversShipping/pickupPrice):
//   - Si el listing tiene xololoShippingMethods → se usa este modelo.
//   - Si NO lo tiene → deriveFromLegacy() reconstruye el nuevo shape a
//     partir de los campos viejos (mismo comportamiento visible al buyer).
// Así los listings publicados antes del refactor siguen funcionando hasta
// que el seller los edite y guarde el nuevo shape.

export const METHOD_PICKUP = 'pickup';
export const METHOD_LOCAL_DELIVERY = 'localDelivery';
export const METHOD_FREIGHT = 'freight';
export const METHOD_SKYDROPX = 'skydropxCarrier';

export const ALL_METHODS = [METHOD_PICKUP, METHOD_LOCAL_DELIVERY, METHOD_SKYDROPX, METHOD_FREIGHT];

// XOLOLO 2026-12-03 — Peso volumétrico (divisor aéreo estándar
// Skydropx MX = 5000 cm³/kg). Skydropx cobra el MAYOR entre peso
// real y peso volumétrico. Exponerlo al seller al capturar
// dimensiones le ayuda a dimensionar la caja para bajar la tarifa.
export const VOLUMETRIC_DIVISOR_CM3_PER_KG = 5000;

// XOLOLO 2026-12-03 — PR 3: espejo cliente de los umbrales server
// (cartShipping.js). Mantener sincronizado.
export const MAX_WEIGHT_KG_PER_BOX = 25;
export const MAX_LONGEST_SIDE_CM = 120;

/**
 * Peso volumétrico en kg a partir de dimensiones en cm. Retorna null
 * si falta alguna dimensión o es ≤ 0.
 *
 * @param {number|string} lengthCm
 * @param {number|string} widthCm
 * @param {number|string} heightCm
 * @returns {number|null} kg (puede tener decimales), redondeado a 2
 */
export const getVolumetricWeightKg = (lengthCm, widthCm, heightCm) => {
  const l = Number(lengthCm);
  const w = Number(widthCm);
  const h = Number(heightCm);
  if (!Number.isFinite(l) || !Number.isFinite(w) || !Number.isFinite(h)) return null;
  if (l <= 0 || w <= 0 || h <= 0) return null;
  const kg = (l * w * h) / VOLUMETRIC_DIVISOR_CM3_PER_KG;
  return Math.round(kg * 100) / 100;
};

/**
 * Decide por cuál peso cobrará Skydropx: el mayor entre real y
 * volumétrico. Útil para avisar al seller "vas a pagar X".
 *
 * @returns {{ chargeable: number, source: 'real' | 'volumetric' | null }}
 */
export const getChargeableWeightKg = (realKg, lengthCm, widthCm, heightCm) => {
  const real = Number(realKg);
  const vol = getVolumetricWeightKg(lengthCm, widthCm, heightCm);
  const hasReal = Number.isFinite(real) && real > 0;
  if (!hasReal && vol == null) return { chargeable: null, source: null };
  if (!hasReal) return { chargeable: vol, source: 'volumetric' };
  if (vol == null) return { chargeable: real, source: 'real' };
  return vol > real
    ? { chargeable: vol, source: 'volumetric' }
    : { chargeable: real, source: 'real' };
};

const emptyConfig = () => ({
  pickup: { enabled: false, instructions: '' },
  // coverageStates: array de estados de MX donde el seller entrega.
  // coverageMunicipios: mapa { estado → [municipios] } — ausencia de
  // key o array vacío = "todos los municipios del estado". Se usa en
  // el checkout para ocultar la opción cuando el buyer está fuera.
  localDelivery: {
    enabled: false,
    priceSubunits: 0,
    zoneDescription: '',
    coverageStates: [],
    coverageMunicipios: {},
  },
  skydropxCarrier: {
    enabled: false,
    sellerCoversShipping: false,
    weightGrams: null,
    dimensionLengthCm: null,
    dimensionWidthCm: null,
    dimensionHeightCm: null,
    // XOLOLO 2026-12-03 — PR 2 ADR-008 cálculo:
    // - itemsPerBox: cuántas unidades caben en una caja de envío.
    //   null o <=1 = comportamiento clásico (1 pieza por caja virtual).
    // - boxWeightGrams: peso del cartón vacío por caja (default 0).
    itemsPerBox: null,
    boxWeightGrams: 0,
  },
  freight: { enabled: false },
});

/**
 * Deriva el nuevo modelo a partir del legacy (deliveryOptions/
 * shippingPricingMode/etc). Sólo se usa cuando el listing NO tiene
 * xololoShippingMethods todavía.
 */
export const deriveFromLegacy = publicData => {
  const cfg = emptyConfig();
  if (!publicData) return cfg;

  const deliveryOptions = Array.isArray(publicData.deliveryOptions)
    ? publicData.deliveryOptions
    : [];

  // Pickup viejo → pickup nuevo. Aceptamos legacy vía deliveryOptions
  // O vía el flag pickupEnabled directo (algunos listings guardaron
  // uno pero no el otro).
  const pickupLegacy = deliveryOptions.includes('pickup') || publicData.pickupEnabled === true;
  if (pickupLegacy) {
    cfg.pickup.enabled = true;
  }

  // Shipping viejo. Igual — aceptamos deliveryOptions.includes('shipping')
  // O el flag shippingEnabled=true. Con cualquiera basta para activar
  // la derivación (algunas versiones anteriores del panel guardaban
  // sólo uno de los dos).
  const shippingEnabled =
    deliveryOptions.includes('shipping') || publicData.shippingEnabled === true;
  const flatPrice = Number(publicData.shippingPriceInSubunitsOneItem) || 0;
  if (shippingEnabled && publicData.shippingPricingMode === 'flat' && flatPrice > 0) {
    cfg.localDelivery.enabled = true;
    cfg.localDelivery.priceSubunits = flatPrice;
    cfg.localDelivery.zoneDescription = '';
  }

  // Shipping viejo con carrier → skydropxCarrier v2 (mismo comportamiento).
  if (shippingEnabled && publicData.shippingPricingMode === 'carrier') {
    cfg.skydropxCarrier.enabled = true;
    cfg.skydropxCarrier.sellerCoversShipping = !!publicData.sellerCoversShipping;
    cfg.skydropxCarrier.weightGrams = publicData.weightGrams || null;
    cfg.skydropxCarrier.dimensionLengthCm = publicData.dimensionLengthCm || null;
    cfg.skydropxCarrier.dimensionWidthCm = publicData.dimensionWidthCm || null;
    cfg.skydropxCarrier.dimensionHeightCm = publicData.dimensionHeightCm || null;
  }
  return cfg;
};

/**
 * Lee el shape efectivo del listing. Prefiere xololoShippingMethods;
 * cae al legacy sólo si no existe. Siempre retorna todos los slots
 * (con enabled:false los que no aplican) para simplificar el consumer.
 */
export const getShippingMethodsFromListing = listing => {
  const pd = listing?.attributes?.publicData || {};
  if (pd.xololoShippingMethods && typeof pd.xololoShippingMethods === 'object') {
    // Merge sobre el default por si el shape guardado tiene keys faltantes.
    const stored = pd.xololoShippingMethods;
    const base = emptyConfig();
    const merged = {
      pickup: { ...base.pickup, ...(stored.pickup || {}) },
      localDelivery: { ...base.localDelivery, ...(stored.localDelivery || {}) },
      skydropxCarrier: { ...base.skydropxCarrier, ...(stored.skydropxCarrier || {}) },
      freight: { ...base.freight, ...(stored.freight || {}) },
    };
    // XOLOLO: fallback defensivo — si el shape v2 existe pero TODOS los
    // métodos están apagados (ej. seller guardó sin marcar nada, o
    // shape se corrompió), Y hay config legacy → derivamos del legacy
    // y OR-mergeamos con el shape v2. Esto arregla listings donde el
    // seller olvidó marcar checkboxes v2 pero tenía legacy carrier/flat.
    const anyEnabled =
      merged.pickup.enabled ||
      merged.localDelivery.enabled ||
      merged.skydropxCarrier.enabled ||
      merged.freight.enabled;
    if (!anyEnabled) {
      const derived = deriveFromLegacy(pd);
      const hasLegacy =
        derived.pickup.enabled ||
        derived.localDelivery.enabled ||
        derived.skydropxCarrier.enabled ||
        derived.freight.enabled;
      if (hasLegacy) return derived;
    }
    return merged;
  }
  return deriveFromLegacy(pd);
};

/**
 * Retorna sólo los métodos habilitados como array [{ key, config }],
 * en orden de preferencia (pickup, local, freight).
 */
export const enabledMethodsList = methods => {
  const out = [];
  if (methods?.pickup?.enabled) out.push({ key: METHOD_PICKUP, config: methods.pickup });
  if (methods?.localDelivery?.enabled)
    out.push({ key: METHOD_LOCAL_DELIVERY, config: methods.localDelivery });
  if (methods?.skydropxCarrier?.enabled)
    out.push({ key: METHOD_SKYDROPX, config: methods.skydropxCarrier });
  if (methods?.freight?.enabled) out.push({ key: METHOD_FREIGHT, config: methods.freight });
  return out;
};

/**
 * XOLOLO Carrito multi-producto (Option D): intersección de métodos
 * entre N listings. Retorna un shape con `enabled=true` sólo para los
 * métodos que TODOS los listings soportan. La config de cada método
 * (priceSubunits, zoneDescription, weight, dims) se toma del PRIMER
 * listing — es la convención "primary controla el precio" del v1.
 *
 * @param {Array<Object>} listings - array de listings de Sharetribe
 * @returns {{ methods, intersectionKeys }} — methods es el shape agregado,
 *   intersectionKeys es el array de keys (['pickup', ...]) con enabled=true.
 *   Si intersectionKeys.length === 0, no hay método compartido.
 */
export const intersectShippingMethods = listings => {
  if (!Array.isArray(listings) || listings.length === 0) {
    return { methods: null, intersectionKeys: [] };
  }
  const perListing = listings.map(l => getShippingMethodsFromListing(l));
  const allKeys = [METHOD_PICKUP, METHOD_LOCAL_DELIVERY, METHOD_SKYDROPX, METHOD_FREIGHT];
  const cfgKey = {
    pickup: 'pickup',
    localDelivery: 'localDelivery',
    skydropxCarrier: 'skydropxCarrier',
    freight: 'freight',
  };

  const intersectionKeys = allKeys.filter(key => {
    const k = cfgKey[key];
    return perListing.every(m => m?.[k]?.enabled === true);
  });

  const primary = perListing[0];
  // Base con todo apagado; encendemos sólo lo que está en la intersección.
  // La config (precio, zona, peso, dims) viene del primary.
  const base = {
    pickup: { enabled: false, instructions: primary?.pickup?.instructions || '' },
    localDelivery: {
      enabled: false,
      priceSubunits: primary?.localDelivery?.priceSubunits || 0,
      zoneDescription: primary?.localDelivery?.zoneDescription || '',
    },
    skydropxCarrier: {
      enabled: false,
      sellerCoversShipping: !!primary?.skydropxCarrier?.sellerCoversShipping,
      weightGrams: primary?.skydropxCarrier?.weightGrams || null,
      dimensionLengthCm: primary?.skydropxCarrier?.dimensionLengthCm || null,
      dimensionWidthCm: primary?.skydropxCarrier?.dimensionWidthCm || null,
      dimensionHeightCm: primary?.skydropxCarrier?.dimensionHeightCm || null,
    },
    freight: { enabled: false },
  };
  intersectionKeys.forEach(key => {
    base[key].enabled = true;
  });

  return { methods: base, intersectionKeys };
};

/**
 * XOLOLO Carrito multi-producto (Option D "comprar por grupos"):
 * agrupa listings por compatibilidad de métodos. Dos listings son
 * compatibles si comparten al menos un método habilitado. Los grupos
 * resultantes se pueden pagar por separado (cada uno tiene su propio
 * checkout con la intersección de métodos de ese grupo).
 *
 * Algoritmo greedy: para cada listing, intenta agregarlo al primer
 * grupo existente donde sea compatible; si no lo es en ninguno, crea
 * uno nuevo. Funciona correctamente para casos típicos (2-3 productos);
 * en escenarios patológicos con muchos productos y compatibilidades
 * cruzadas complejas puede no dar el mínimo número de grupos — pero es
 * predecible y suficiente para v1.
 *
 * @param {Array<Object>} listings
 * @returns {Array<{ listings: Array, methods, intersectionKeys }>}
 *   — array de grupos, cada uno con sus listings y la intersección de
 *   métodos del grupo (útil para el selector y el checkout).
 */
export const groupListingsByCompatibility = listings => {
  if (!Array.isArray(listings) || listings.length === 0) return [];
  const groups = []; // [{ listings: [...] }]
  for (const l of listings) {
    let placed = false;
    for (const g of groups) {
      const test = intersectShippingMethods([...g.listings, l]);
      if (test.intersectionKeys.length > 0) {
        g.listings.push(l);
        placed = true;
        break;
      }
    }
    if (!placed) {
      groups.push({ listings: [l] });
    }
  }
  // Enriquecer cada grupo con su intersección definitiva.
  return groups.map(g => {
    const { methods, intersectionKeys } = intersectShippingMethods(g.listings);
    return { listings: g.listings, methods, intersectionKeys };
  });
};

/**
 * Label legible para el buyer (usable en checkout y confirmación).
 */
export const methodLabel = key => {
  switch (key) {
    case METHOD_PICKUP:
      return 'Recolección en domicilio del vendedor';
    case METHOD_LOCAL_DELIVERY:
      return 'Envío local (zona)';
    case METHOD_SKYDROPX:
      return 'Cotizar con paquetería (Skydropx)';
    case METHOD_FREIGHT:
      return 'Envío por flete (cotizado después)';
    default:
      return key;
  }
};

/**
 * XOLOLO Cart #21: devuelve las keys enabled de un shape de métodos.
 * Útil para comparar con otro shape y detectar intersección vacía.
 */
export const enabledMethodKeys = methods => {
  if (!methods) return [];
  return ALL_METHODS.filter(k => methods?.[k]?.enabled === true);
};

/**
 * XOLOLO Cart #21: decide si agregar un nuevo listing al carrito del
 * seller forzaría a crear un segundo "grupo de compatibilidad" (Option D).
 *
 * Entrada:
 *   - cartItems: array de items del cart.duck. Cada item puede traer
 *     `shippingMethods` (shape de getShippingMethodsFromListing). Items
 *     guardados antes de #21 no lo tienen — se asumen compatibles con
 *     cualquier método para no bloquear al buyer con falsos positivos.
 *   - newItemMethods: shape de métodos del listing que se intenta agregar.
 *
 * Reglas:
 *   - Carrito vacío → false (nunca hay incompatibilidad).
 *   - Nuevo item sin ningún método habilitado → true (no comparte con nada).
 *   - Todos los items existentes sin shippingMethods → false (legacy; no
 *     podemos juzgar sin re-fetchear, mejor dejar pasar silenciosamente).
 *   - Al menos un item existente CON shippingMethods: se calcula la
 *     intersección de keys enabled entre todos esos items + el nuevo. Si
 *     la intersección es vacía → true (habrá 2+ grupos en checkout).
 *
 * @param {Array<Object>} cartItems
 * @param {Object} newItemMethods
 * @returns {{
 *   wouldSplit: boolean,
 *   currentGroupKeys: Array<string>,   // intersección de los items ya en cart (con methods)
 *   newItemKeys: Array<string>,         // enabled keys del nuevo item
 *   sharedKeys: Array<string>,          // intersección total si no hay split
 * }}
 */
export const wouldCreateNewGroup = (cartItems, newItemMethods) => {
  const items = Array.isArray(cartItems) ? cartItems : [];
  const newItemKeys = enabledMethodKeys(newItemMethods);

  const itemsWithMethods = items.filter(
    i => i && i.shippingMethods && typeof i.shippingMethods === 'object'
  );
  if (itemsWithMethods.length === 0) {
    // Carrito vacío o todos legacy sin snapshot — no podemos juzgar.
    return {
      wouldSplit: false,
      currentGroupKeys: [],
      newItemKeys,
      sharedKeys: newItemKeys,
    };
  }

  // Intersección de los items existentes con snapshot.
  const currentGroupKeys = ALL_METHODS.filter(key =>
    itemsWithMethods.every(i => i.shippingMethods?.[key]?.enabled === true)
  );
  // Intersección total (incluyendo el nuevo item).
  const sharedKeys = currentGroupKeys.filter(k => newItemKeys.includes(k));

  return {
    wouldSplit: sharedKeys.length === 0,
    currentGroupKeys,
    newItemKeys,
    sharedKeys,
  };
};
