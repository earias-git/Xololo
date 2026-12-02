// XOLOLO 2026-12-02 — ADR-008: motor server-side de precios escalonados.
//
// Este módulo recalcula el unitPrice efectivo de un listing según
// publicData.pricingTiers + quantity. El cliente NUNCA envía el precio;
// el server es la fuente de verdad.
//
// Se invoca desde server/api-util/lineItems.js dentro de
// transactionLineItems. Si el listing no tiene pricingTiers o la qty
// no alcanza ningún tier, retorna el precio original del listing
// (cero regresión).
//
// Espejo del motor cliente (src/util/pricingTiers.js). CommonJS para
// ser requerido desde Express / lineItems.js sin babel.
//
// LOCKED (ADR-008):
//   - Motor PLANO: toda la qty paga el precio del tier alcanzado,
//     no marginal.
//   - Max 2 tiers (medioMayoreo + mayoreo).
//   - Si el shape está malformado, retorna el basePrice del listing.
//     NUNCA retorna un precio 0 por un shape inválido.

const TIER_IDS = {
  B2C: 'b2c',
  MEDIO_MAYOREO: 'medioMayoreo',
  MAYOREO: 'mayoreo',
};

const isPositiveInt = n => Number.isInteger(n) && n > 0;

/**
 * Dada la config de tiers y una cantidad, retorna el unitPrice
 * efectivo en subunits + el tier aplicado.
 *
 * @param {Object|null} pricingTiers - publicData.pricingTiers del master
 * @param {number} qty - cantidad del order (entero ≥ 1)
 * @param {number} fallbackBasePriceSubunits - listing.attributes.price.amount
 * @returns {{ unitPriceSubunits: number, tierId: string, discountPct: number }}
 */
const getEffectiveUnitPriceSubunits = (pricingTiers, qty, fallbackBasePriceSubunits) => {
  const safeFallback = isPositiveInt(fallbackBasePriceSubunits) ? fallbackBasePriceSubunits : 0;
  const qtyNum = isPositiveInt(qty) ? qty : 1;

  // Sin tiers o tiers deshabilitados → precio base.
  if (!pricingTiers || typeof pricingTiers !== 'object' || !pricingTiers.enabled) {
    return { unitPriceSubunits: safeFallback, tierId: TIER_IDS.B2C, discountPct: 0 };
  }

  const base = isPositiveInt(pricingTiers.basePrice) ? pricingTiers.basePrice : safeFallback;
  const medio = pricingTiers.medioMayoreo;
  const mayoreo = pricingTiers.mayoreo;
  const medioEnabled = !!(medio && medio.enabled);
  const mayoreoEnabled = !!(mayoreo && mayoreo.enabled);

  // Mayoreo tiene prioridad (qty mayor absorbe medio).
  if (
    mayoreoEnabled &&
    isPositiveInt(mayoreo.minQty) &&
    isPositiveInt(mayoreo.unitPrice) &&
    qtyNum >= mayoreo.minQty
  ) {
    return {
      unitPriceSubunits: mayoreo.unitPrice,
      tierId: TIER_IDS.MAYOREO,
      discountPct: mayoreo.discountPct || 0,
    };
  }

  if (
    medioEnabled &&
    isPositiveInt(medio.minQty) &&
    isPositiveInt(medio.unitPrice) &&
    qtyNum >= medio.minQty
  ) {
    return {
      unitPriceSubunits: medio.unitPrice,
      tierId: TIER_IDS.MEDIO_MAYOREO,
      discountPct: medio.discountPct || 0,
    };
  }

  return { unitPriceSubunits: base, tierId: TIER_IDS.B2C, discountPct: 0 };
};

/**
 * Helper de alto nivel: recibe un listing (con .attributes.price y
 * .attributes.publicData.pricingTiers) y una qty, devuelve el precio
 * efectivo en subunits que lineItems.js debe usar.
 *
 * Fallback SEGURO: si cualquier cosa falla, retorna
 * listing.attributes.price.amount (nunca 0, nunca undefined).
 */
const resolveListingEffectiveUnitPriceSubunits = (listing, qty) => {
  const priceAttr = listing?.attributes?.price;
  const basePriceSubunits = isPositiveInt(priceAttr?.amount) ? priceAttr.amount : 0;
  const pricingTiers = listing?.attributes?.publicData?.pricingTiers;
  const { unitPriceSubunits } = getEffectiveUnitPriceSubunits(
    pricingTiers,
    qty,
    basePriceSubunits
  );
  return isPositiveInt(unitPriceSubunits) ? unitPriceSubunits : basePriceSubunits;
};

module.exports = {
  TIER_IDS,
  getEffectiveUnitPriceSubunits,
  resolveListingEffectiveUnitPriceSubunits,
};
