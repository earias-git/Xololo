// XOLOLO 2026-12-02 — ADR-008: Precios escalonados por volumen.
//
// Motor plano (no marginal): toda la cantidad paga el precio del tier
// alcanzado. Dos tiers opcionales e independientes:
//   - medioMayoreo: descuento moderado a partir de minQty
//   - mayoreo: descuento mayor a partir de minQty mayor
//
// Tiers viven en publicData.pricingTiers del MASTER listing. Siblings
// de variante leen vía pull (igual que variantValueImages de ADR-003).
// NO se replican a siblings.
//
// LOCKED (ver docs/decisions/ADR-008-pricing-tiers.md):
//   - Motor plano, no marginal.
//   - Max 2 tiers (medioMayoreo + mayoreo). NO agregar un tercero.
//   - Solo sellers 'store'. El panel es invisible a casual_reseller
//     (gate en PricingTiersSection + fallback server-side).
//   - Server SIEMPRE recalcula unitPrice desde tiers + qty; nunca
//     confía en un unitPrice enviado por el cliente.

export const TIER_IDS = {
  B2C: 'b2c',
  MEDIO_MAYOREO: 'medioMayoreo',
  MAYOREO: 'mayoreo',
};

export const VALIDATION_ERRORS = {
  MIN_QTY_INVALID: 'min_qty_invalid',
  DISCOUNT_OUT_OF_RANGE: 'discount_out_of_range',
  MAYOREO_MIN_QTY_NOT_GREATER: 'mayoreo_min_qty_not_greater',
  MAYOREO_DISCOUNT_SMALLER: 'mayoreo_discount_smaller',
  NO_TIER_ENABLED: 'no_tier_enabled',
  BASE_PRICE_MISSING: 'base_price_missing',
};

const isPositiveInt = n => Number.isInteger(n) && n > 0;
const isPositiveNumber = n => typeof n === 'number' && Number.isFinite(n) && n > 0;

const computeUnitPrice = (basePriceSubUnits, discountPct) => {
  // Redondeo al centavo más cercano.
  const factor = (100 - discountPct) / 100;
  return Math.round(basePriceSubUnits * factor);
};

// XOLOLO 2026-12-03 — unitPrice ahora es la fuente de verdad del tier
// (respeta exactamente lo que el seller tipea). discountPct queda
// como derivado con 1 decimal de precisión.
const computeDiscountPct = (basePriceSubUnits, unitPriceSubUnits) => {
  if (!isPositiveInt(basePriceSubUnits) || !isPositiveInt(unitPriceSubUnits)) return null;
  const raw = (1 - unitPriceSubUnits / basePriceSubUnits) * 100;
  return Math.round(raw * 10) / 10;
};

/**
 * Construye un shape normalizado de pricingTiers listo para persistir.
 * Recibe los inputs crudos del wizard y devuelve el objeto con
 * unitPrice + discountPct coherentes.
 *
 * Fuente de verdad: unitPrice (lo que el seller ingresa).
 * Si llega SOLO discountPct (compat legacy / tests antiguos), lo
 * usa para computar unitPrice.
 *
 * @param {Object} params
 * @param {number} params.basePriceSubUnits - listing.attributes.price.amount
 * @param {Object} params.medioMayoreo - { enabled, minQty, unitPrice? discountPct? }
 * @param {Object} params.mayoreo - { enabled, minQty, unitPrice? discountPct? }
 * @returns {Object} publicData.pricingTiers shape
 */
export const buildPricingTiers = ({ basePriceSubUnits, medioMayoreo, mayoreo }) => {
  const resolveTier = tier => {
    if (!tier || !tier.enabled) return { enabled: false };
    let unitPrice = null;
    let discountPct = null;
    // Preferimos unitPrice cuando viene (nuevo canon). Sino, discountPct
    // (compat): deriva unitPrice redondeando.
    if (isPositiveInt(tier.unitPrice) && isPositiveInt(basePriceSubUnits)) {
      unitPrice = tier.unitPrice;
      discountPct = computeDiscountPct(basePriceSubUnits, unitPrice);
    } else if (
      isPositiveNumber(tier.discountPct) &&
      tier.discountPct <= 99.9 &&
      isPositiveInt(basePriceSubUnits)
    ) {
      discountPct = Math.round(tier.discountPct * 10) / 10;
      unitPrice = computeUnitPrice(basePriceSubUnits, discountPct);
    }
    return {
      enabled: true,
      minQty: tier.minQty,
      unitPrice,
      discountPct,
    };
  };

  const medioEnabled = !!(medioMayoreo && medioMayoreo.enabled);
  const mayoreoEnabled = !!(mayoreo && mayoreo.enabled);

  return {
    enabled: medioEnabled || mayoreoEnabled,
    basePrice: basePriceSubUnits,
    medioMayoreo: resolveTier(medioMayoreo),
    mayoreo: resolveTier(mayoreo),
  };
};

/**
 * Valida un shape de pricingTiers y devuelve lista de errores.
 * Se usa client-side (al vuelo en el wizard) y server-side (al
 * persistir listing).
 *
 * @param {Object} pricingTiers - resultado de buildPricingTiers o input crudo
 * @returns {Array<{ field: string, code: string }>} errores
 */
export const validatePricingTiers = pricingTiers => {
  const errors = [];

  if (!pricingTiers || !pricingTiers.enabled) {
    return errors;
  }

  if (!isPositiveInt(pricingTiers.basePrice)) {
    errors.push({ field: 'basePrice', code: VALIDATION_ERRORS.BASE_PRICE_MISSING });
    return errors;
  }

  const medio = pricingTiers.medioMayoreo;
  const mayoreo = pricingTiers.mayoreo;
  const medioEnabled = !!(medio && medio.enabled);
  const mayoreoEnabled = !!(mayoreo && mayoreo.enabled);

  if (!medioEnabled && !mayoreoEnabled) {
    errors.push({ field: 'root', code: VALIDATION_ERRORS.NO_TIER_ENABLED });
    return errors;
  }

  // XOLOLO 2026-12-03 — discountPct puede ser decimal (ej. 3.5%).
  // Rango válido: 0.1 .. 99.9.
  const isValidPct = pct => isPositiveNumber(pct) && pct >= 0.1 && pct <= 99.9;

  if (medioEnabled) {
    if (!isPositiveInt(medio.minQty) || medio.minQty < 2) {
      errors.push({ field: 'medioMayoreo.minQty', code: VALIDATION_ERRORS.MIN_QTY_INVALID });
    }
    if (!isValidPct(medio.discountPct)) {
      errors.push({
        field: 'medioMayoreo.discountPct',
        code: VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE,
      });
    }
  }

  if (mayoreoEnabled) {
    if (!isPositiveInt(mayoreo.minQty) || mayoreo.minQty < 2) {
      errors.push({ field: 'mayoreo.minQty', code: VALIDATION_ERRORS.MIN_QTY_INVALID });
    }
    if (!isValidPct(mayoreo.discountPct)) {
      errors.push({
        field: 'mayoreo.discountPct',
        code: VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE,
      });
    }
  }

  // Validación relacional solo si los dos están enabled y pasan las
  // validaciones individuales mínimas.
  if (medioEnabled && mayoreoEnabled && isPositiveInt(medio.minQty) && isPositiveInt(mayoreo.minQty)) {
    if (mayoreo.minQty <= medio.minQty) {
      errors.push({
        field: 'mayoreo.minQty',
        code: VALIDATION_ERRORS.MAYOREO_MIN_QTY_NOT_GREATER,
      });
    }
  }

  if (
    medioEnabled &&
    mayoreoEnabled &&
    isValidPct(medio.discountPct) &&
    isValidPct(mayoreo.discountPct)
  ) {
    if (mayoreo.discountPct < medio.discountPct) {
      errors.push({
        field: 'mayoreo.discountPct',
        code: VALIDATION_ERRORS.MAYOREO_DISCOUNT_SMALLER,
      });
    }
  }

  return errors;
};

/**
 * Dada una qty, devuelve el tier efectivo y el precio por unidad.
 * Motor PLANO: toda la qty paga el precio del tier alcanzado.
 *
 * Si pricingTiers es null/undefined/disabled → retorna tier b2c con
 * basePrice recibido como fallback (que el caller debe pasar desde
 * listing.attributes.price.amount).
 *
 * @param {Object|null} pricingTiers - publicData.pricingTiers del master
 * @param {number} qty - cantidad pedida (≥ 1)
 * @param {number} fallbackBasePrice - usado si pricingTiers no existe/disabled
 * @returns {{ unitPrice: number, tierId: string, discountPct: number }}
 */
export const getEffectiveUnitPrice = (pricingTiers, qty, fallbackBasePrice) => {
  const qtyNum = isPositiveInt(qty) ? qty : 1;

  if (!pricingTiers || !pricingTiers.enabled) {
    return {
      unitPrice: pricingTiers?.basePrice || fallbackBasePrice,
      tierId: TIER_IDS.B2C,
      discountPct: 0,
    };
  }

  const basePrice = pricingTiers.basePrice || fallbackBasePrice;
  const medio = pricingTiers.medioMayoreo;
  const mayoreo = pricingTiers.mayoreo;

  // Mayoreo tiene prioridad (qty mayor absorbe medioMayoreo).
  if (mayoreo && mayoreo.enabled && qtyNum >= mayoreo.minQty) {
    return {
      unitPrice: mayoreo.unitPrice,
      tierId: TIER_IDS.MAYOREO,
      discountPct: mayoreo.discountPct,
    };
  }

  if (medio && medio.enabled && qtyNum >= medio.minQty) {
    return {
      unitPrice: medio.unitPrice,
      tierId: TIER_IDS.MEDIO_MAYOREO,
      discountPct: medio.discountPct,
    };
  }

  return {
    unitPrice: basePrice,
    tierId: TIER_IDS.B2C,
    discountPct: 0,
  };
};

/**
 * Total de línea = unitPrice × qty. Devuelve también breakdown para UI.
 */
export const getLineTotal = (pricingTiers, qty, fallbackBasePrice) => {
  const effective = getEffectiveUnitPrice(pricingTiers, qty, fallbackBasePrice);
  const qtyNum = isPositiveInt(qty) ? qty : 1;
  const basePrice = pricingTiers?.basePrice || fallbackBasePrice;
  const subtotal = effective.unitPrice * qtyNum;
  const baseTotal = basePrice * qtyNum;
  const savings = baseTotal - subtotal;
  return {
    ...effective,
    qty: qtyNum,
    subtotal,
    baseTotal,
    savings,
  };
};

/**
 * Devuelve los rangos legibles para la tabla del buyer (PR 2).
 * Mantenemos la función aquí para que client y server puedan
 * renderizar tabla idéntica.
 *
 * @returns {Array<{ tierId, label, fromQty, toQty, unitPrice, discountPct }>}
 */
export const describeTierRanges = (pricingTiers, basePriceSubUnits) => {
  if (!pricingTiers || !pricingTiers.enabled) {
    return [
      {
        tierId: TIER_IDS.B2C,
        fromQty: 1,
        toQty: null,
        unitPrice: basePriceSubUnits,
        discountPct: 0,
      },
    ];
  }

  const base = pricingTiers.basePrice || basePriceSubUnits;
  const medio = pricingTiers.medioMayoreo;
  const mayoreo = pricingTiers.mayoreo;
  const medioEnabled = !!(medio && medio.enabled);
  const mayoreoEnabled = !!(mayoreo && mayoreo.enabled);

  const ranges = [];

  // B2C siempre primero: desde 1 hasta el siguiente threshold -1.
  let b2cToQty = null;
  if (medioEnabled) b2cToQty = medio.minQty - 1;
  else if (mayoreoEnabled) b2cToQty = mayoreo.minQty - 1;

  ranges.push({
    tierId: TIER_IDS.B2C,
    fromQty: 1,
    toQty: b2cToQty,
    unitPrice: base,
    discountPct: 0,
  });

  if (medioEnabled) {
    ranges.push({
      tierId: TIER_IDS.MEDIO_MAYOREO,
      fromQty: medio.minQty,
      toQty: mayoreoEnabled ? mayoreo.minQty - 1 : null,
      unitPrice: medio.unitPrice,
      discountPct: medio.discountPct,
    });
  }

  if (mayoreoEnabled) {
    ranges.push({
      tierId: TIER_IDS.MAYOREO,
      fromQty: mayoreo.minQty,
      toQty: null,
      unitPrice: mayoreo.unitPrice,
      discountPct: mayoreo.discountPct,
    });
  }

  return ranges;
};
