// XOLOLO 2026-12-02 — ADR-008: validación server-side de pricingTiers.
//
// Espejo del validador cliente (src/util/pricingTiers.js) con el mismo
// shape de errores. CommonJS para consumir desde Express.
//
// Se invoca desde server/api/team-as.js#updateListing SOLO cuando el
// patch incluye `publicData.pricingTiers`. Si no viene en el patch,
// este módulo no se ejecuta: cero regresión en flujos existentes.
//
// LOCKED (ADR-008):
//   - Los códigos de error deben coincidir con los del cliente.
//   - minQty mínimo 2, discountPct 1-99, monotonía entre tiers.

const VALIDATION_ERRORS = {
  MIN_QTY_INVALID: 'min_qty_invalid',
  DISCOUNT_OUT_OF_RANGE: 'discount_out_of_range',
  MAYOREO_MIN_QTY_NOT_GREATER: 'mayoreo_min_qty_not_greater',
  MAYOREO_DISCOUNT_SMALLER: 'mayoreo_discount_smaller',
  NO_TIER_ENABLED: 'no_tier_enabled',
  BASE_PRICE_MISSING: 'base_price_missing',
  SHAPE_INVALID: 'shape_invalid',
};

const isPositiveInt = n => Number.isInteger(n) && n > 0;
const isPositiveNumber = n => typeof n === 'number' && Number.isFinite(n) && n > 0;
// XOLOLO 2026-12-03 — discountPct puede ser decimal (ej. 3.5) porque
// la fuente de verdad ahora es unitPrice. Rango válido: 0.1 .. 99.9.
const isValidPct = n => isPositiveNumber(n) && n >= 0.1 && n <= 99.9;

const validateTier = (tier, prefix, errors) => {
  if (!tier || tier.enabled !== true) return;
  if (!isPositiveInt(tier.minQty) || tier.minQty < 2) {
    errors.push({ field: `${prefix}.minQty`, code: VALIDATION_ERRORS.MIN_QTY_INVALID });
  }
  if (!isValidPct(tier.discountPct)) {
    errors.push({ field: `${prefix}.discountPct`, code: VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE });
  }
};

/**
 * Valida un shape de publicData.pricingTiers. Retorna lista de errores.
 * Lista vacía → shape válido (o null/undefined, que es también válido).
 *
 * @param {Object|null} pricingTiers
 * @returns {Array<{ field, code }>}
 */
const validatePricingTiers = pricingTiers => {
  const errors = [];

  // null o undefined es válido: el seller no configuró tiers.
  if (pricingTiers === null || pricingTiers === undefined) return errors;

  if (typeof pricingTiers !== 'object' || Array.isArray(pricingTiers)) {
    errors.push({ field: 'root', code: VALIDATION_ERRORS.SHAPE_INVALID });
    return errors;
  }

  // enabled=false con el resto del shape es válido (lo trata como "sin tiers").
  if (!pricingTiers.enabled) return errors;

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

  validateTier(medio, 'medioMayoreo', errors);
  validateTier(mayoreo, 'mayoreo', errors);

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
 * Extrae pricingTiers del patch que el cliente envía al endpoint de
 * updateListing. Devuelve el objeto o `undefined` si el patch no toca
 * esa key (en cuyo caso no hay nada que validar).
 *
 * El patch puede llegar en varios formatos (Sharetribe tolera):
 *   - { publicData: { pricingTiers: {...} } }
 *   - { attributes: { publicData: { pricingTiers: {...} } } }
 */
const extractPricingTiersFromPatch = patch => {
  if (!patch || typeof patch !== 'object') return undefined;
  const direct = patch.publicData?.pricingTiers;
  if (direct !== undefined) return direct;
  const nested = patch.attributes?.publicData?.pricingTiers;
  return nested;
};

module.exports = {
  VALIDATION_ERRORS,
  validatePricingTiers,
  extractPricingTiersFromPatch,
};
