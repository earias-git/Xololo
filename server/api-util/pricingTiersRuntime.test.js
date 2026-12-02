const {
  TIER_IDS,
  getEffectiveUnitPriceSubunits,
  resolveListingEffectiveUnitPriceSubunits,
} = require('./pricingTiersRuntime');

const tiers = {
  enabled: true,
  basePrice: 3500,
  medioMayoreo: { enabled: true, minQty: 100, discountPct: 10, unitPrice: 3150 },
  mayoreo: { enabled: true, minQty: 501, discountPct: 15, unitPrice: 2975 },
};

describe('server/pricingTiersRuntime — getEffectiveUnitPriceSubunits', () => {
  it('qty=1 → B2C (3500)', () => {
    const r = getEffectiveUnitPriceSubunits(tiers, 1, 3500);
    expect(r.unitPriceSubunits).toBe(3500);
    expect(r.tierId).toBe(TIER_IDS.B2C);
  });

  it('qty=100 (threshold medio exacto) → 3150', () => {
    const r = getEffectiveUnitPriceSubunits(tiers, 100, 3500);
    expect(r.unitPriceSubunits).toBe(3150);
    expect(r.tierId).toBe(TIER_IDS.MEDIO_MAYOREO);
  });

  it('qty=250 → plano: 3150 (todas las unidades)', () => {
    const r = getEffectiveUnitPriceSubunits(tiers, 250, 3500);
    expect(r.unitPriceSubunits).toBe(3150);
  });

  it('qty=501 → mayoreo 2975', () => {
    const r = getEffectiveUnitPriceSubunits(tiers, 501, 3500);
    expect(r.unitPriceSubunits).toBe(2975);
    expect(r.tierId).toBe(TIER_IDS.MAYOREO);
  });

  it('pricingTiers null → basePrice fallback', () => {
    const r = getEffectiveUnitPriceSubunits(null, 500, 3500);
    expect(r.unitPriceSubunits).toBe(3500);
    expect(r.tierId).toBe(TIER_IDS.B2C);
  });

  it('pricingTiers disabled → basePrice fallback', () => {
    const r = getEffectiveUnitPriceSubunits({ enabled: false }, 500, 4500);
    expect(r.unitPriceSubunits).toBe(4500);
  });

  it('shape malformado (medioMayoreo sin unitPrice) → cae a B2C', () => {
    const bad = {
      enabled: true,
      basePrice: 3500,
      medioMayoreo: { enabled: true, minQty: 100 }, // sin unitPrice
      mayoreo: { enabled: false },
    };
    const r = getEffectiveUnitPriceSubunits(bad, 200, 3500);
    expect(r.unitPriceSubunits).toBe(3500);
    expect(r.tierId).toBe(TIER_IDS.B2C);
  });

  it('qty=0 o negativa → tratada como 1 (B2C)', () => {
    expect(getEffectiveUnitPriceSubunits(tiers, 0, 3500).tierId).toBe(TIER_IDS.B2C);
    expect(getEffectiveUnitPriceSubunits(tiers, -5, 3500).tierId).toBe(TIER_IDS.B2C);
  });

  it('string pasado como pricingTiers → fallback seguro', () => {
    const r = getEffectiveUnitPriceSubunits('corrupted', 500, 3500);
    expect(r.unitPriceSubunits).toBe(3500);
  });
});

describe('server/pricingTiersRuntime — resolveListingEffectiveUnitPriceSubunits', () => {
  it('listing con tiers, qty alcanza medio → 3150', () => {
    const listing = {
      attributes: {
        price: { amount: 3500, currency: 'MXN' },
        publicData: { pricingTiers: tiers },
      },
    };
    expect(resolveListingEffectiveUnitPriceSubunits(listing, 250)).toBe(3150);
  });

  it('listing sin tiers → precio original', () => {
    const listing = {
      attributes: {
        price: { amount: 3500, currency: 'MXN' },
        publicData: {},
      },
    };
    expect(resolveListingEffectiveUnitPriceSubunits(listing, 250)).toBe(3500);
  });

  it('listing sin precio → 0 fallback seguro (no undefined/NaN)', () => {
    const listing = { attributes: { publicData: {} } };
    expect(resolveListingEffectiveUnitPriceSubunits(listing, 1)).toBe(0);
  });

  it('listing undefined → 0 fallback (no explota)', () => {
    expect(resolveListingEffectiveUnitPriceSubunits(undefined, 1)).toBe(0);
    expect(resolveListingEffectiveUnitPriceSubunits(null, 1)).toBe(0);
  });

  it('qty=1 nunca aplica descuento aunque tiers existan', () => {
    const listing = {
      attributes: {
        price: { amount: 3500, currency: 'MXN' },
        publicData: { pricingTiers: tiers },
      },
    };
    expect(resolveListingEffectiveUnitPriceSubunits(listing, 1)).toBe(3500);
  });
});
