import {
  TIER_IDS,
  VALIDATION_ERRORS,
  buildPricingTiers,
  validatePricingTiers,
  getEffectiveUnitPrice,
  getLineTotal,
  describeTierRanges,
} from './pricingTiers';

// Escenario base del ADR: nochebuena $35.00 MXN (3500 centavos)
// medio-mayoreo desde 100 con 10% → $31.50 (3150)
// mayoreo desde 501 con 15% → $29.75 (2975)
const BASE = 3500;
const buildFull = () =>
  buildPricingTiers({
    basePriceSubUnits: BASE,
    medioMayoreo: { enabled: true, minQty: 100, discountPct: 10 },
    mayoreo: { enabled: true, minQty: 501, discountPct: 15 },
  });

describe('pricingTiers — buildPricingTiers', () => {
  it('construye shape con ambos tiers y unitPrice cacheado correcto', () => {
    const tiers = buildFull();
    expect(tiers.enabled).toBe(true);
    expect(tiers.basePrice).toBe(3500);
    expect(tiers.medioMayoreo.enabled).toBe(true);
    expect(tiers.medioMayoreo.unitPrice).toBe(3150); // 3500 × 0.90
    expect(tiers.mayoreo.enabled).toBe(true);
    expect(tiers.mayoreo.unitPrice).toBe(2975); // 3500 × 0.85
  });

  it('medioMayoreo disabled → mayoreo solo', () => {
    const tiers = buildPricingTiers({
      basePriceSubUnits: BASE,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: true, minQty: 100, discountPct: 20 },
    });
    expect(tiers.enabled).toBe(true);
    expect(tiers.medioMayoreo.enabled).toBe(false);
    expect(tiers.mayoreo.enabled).toBe(true);
    expect(tiers.mayoreo.unitPrice).toBe(2800);
  });

  it('ambos disabled → enabled=false global', () => {
    const tiers = buildPricingTiers({
      basePriceSubUnits: BASE,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: false },
    });
    expect(tiers.enabled).toBe(false);
  });

  it('redondea al centavo (precio con decimal fraccional)', () => {
    // 3333 × 0.85 = 2833.05 → 2833
    const tiers = buildPricingTiers({
      basePriceSubUnits: 3333,
      medioMayoreo: { enabled: true, minQty: 10, discountPct: 15 },
      mayoreo: { enabled: false },
    });
    expect(tiers.medioMayoreo.unitPrice).toBe(2833);
  });
});

describe('pricingTiers — validatePricingTiers', () => {
  it('shape válido → sin errores', () => {
    expect(validatePricingTiers(buildFull())).toEqual([]);
  });

  it('pricingTiers null → sin errores (no tiers configurados)', () => {
    expect(validatePricingTiers(null)).toEqual([]);
    expect(validatePricingTiers(undefined)).toEqual([]);
    expect(validatePricingTiers({ enabled: false })).toEqual([]);
  });

  it('enabled sin ningún tier → NO_TIER_ENABLED', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({ field: 'root', code: VALIDATION_ERRORS.NO_TIER_ENABLED });
  });

  it('basePrice faltante → BASE_PRICE_MISSING', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: 0,
      medioMayoreo: { enabled: true, minQty: 100, discountPct: 10 },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({
      field: 'basePrice',
      code: VALIDATION_ERRORS.BASE_PRICE_MISSING,
    });
  });

  it('minQty = 1 → MIN_QTY_INVALID (mínimo 2 para mayoreo)', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: true, minQty: 1, discountPct: 10 },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({
      field: 'medioMayoreo.minQty',
      code: VALIDATION_ERRORS.MIN_QTY_INVALID,
    });
  });

  it('discount > 99 → DISCOUNT_OUT_OF_RANGE', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: true, minQty: 100, discountPct: 150 },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({
      field: 'medioMayoreo.discountPct',
      code: VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE,
    });
  });

  it('discount = 0 → DISCOUNT_OUT_OF_RANGE', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: true, minQty: 100, discountPct: 0 },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({
      field: 'medioMayoreo.discountPct',
      code: VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE,
    });
  });

  it('mayoreo.minQty ≤ medio.minQty → MAYOREO_MIN_QTY_NOT_GREATER', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: true, minQty: 500, discountPct: 10 },
      mayoreo: { enabled: true, minQty: 500, discountPct: 15 },
    });
    expect(errors).toContainEqual({
      field: 'mayoreo.minQty',
      code: VALIDATION_ERRORS.MAYOREO_MIN_QTY_NOT_GREATER,
    });
  });

  it('mayoreo.discount < medio.discount → MAYOREO_DISCOUNT_SMALLER', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: true, minQty: 100, discountPct: 15 },
      mayoreo: { enabled: true, minQty: 500, discountPct: 10 },
    });
    expect(errors).toContainEqual({
      field: 'mayoreo.discountPct',
      code: VALIDATION_ERRORS.MAYOREO_DISCOUNT_SMALLER,
    });
  });

  it('mayoreo.discount == medio.discount → VÁLIDO (regla es ≥)', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: true, minQty: 100, discountPct: 10 },
      mayoreo: { enabled: true, minQty: 500, discountPct: 10 },
    });
    expect(errors).toEqual([]);
  });

  it('solo mayoreo (sin medio) → válido', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: BASE,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: true, minQty: 50, discountPct: 20 },
    });
    expect(errors).toEqual([]);
  });
});

describe('pricingTiers — getEffectiveUnitPrice (motor PLANO)', () => {
  const tiers = buildFull();

  it('qty = 1 → B2C precio base', () => {
    const r = getEffectiveUnitPrice(tiers, 1);
    expect(r.unitPrice).toBe(3500);
    expect(r.tierId).toBe(TIER_IDS.B2C);
    expect(r.discountPct).toBe(0);
  });

  it('qty = 99 → B2C (una unidad antes del threshold)', () => {
    const r = getEffectiveUnitPrice(tiers, 99);
    expect(r.unitPrice).toBe(3500);
    expect(r.tierId).toBe(TIER_IDS.B2C);
  });

  it('qty = 100 (exacto threshold) → medioMayoreo', () => {
    const r = getEffectiveUnitPrice(tiers, 100);
    expect(r.unitPrice).toBe(3150);
    expect(r.tierId).toBe(TIER_IDS.MEDIO_MAYOREO);
    expect(r.discountPct).toBe(10);
  });

  it('qty = 250 → medioMayoreo (plano, TODAS las unidades)', () => {
    const r = getEffectiveUnitPrice(tiers, 250);
    expect(r.unitPrice).toBe(3150);
    expect(r.tierId).toBe(TIER_IDS.MEDIO_MAYOREO);
  });

  it('qty = 500 → medioMayoreo (una antes de mayoreo)', () => {
    const r = getEffectiveUnitPrice(tiers, 500);
    expect(r.tierId).toBe(TIER_IDS.MEDIO_MAYOREO);
  });

  it('qty = 501 (exacto threshold mayoreo) → mayoreo', () => {
    const r = getEffectiveUnitPrice(tiers, 501);
    expect(r.unitPrice).toBe(2975);
    expect(r.tierId).toBe(TIER_IDS.MAYOREO);
    expect(r.discountPct).toBe(15);
  });

  it('qty = 10000 → mayoreo', () => {
    const r = getEffectiveUnitPrice(tiers, 10000);
    expect(r.unitPrice).toBe(2975);
    expect(r.tierId).toBe(TIER_IDS.MAYOREO);
  });

  it('pricingTiers null → B2C fallback', () => {
    const r = getEffectiveUnitPrice(null, 500, 4000);
    expect(r.unitPrice).toBe(4000);
    expect(r.tierId).toBe(TIER_IDS.B2C);
  });

  it('pricingTiers disabled → B2C fallback', () => {
    const r = getEffectiveUnitPrice({ enabled: false, basePrice: 4500 }, 500);
    expect(r.unitPrice).toBe(4500);
    expect(r.tierId).toBe(TIER_IDS.B2C);
  });

  it('solo mayoreo enabled, qty debajo → B2C', () => {
    const t = buildPricingTiers({
      basePriceSubUnits: BASE,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: true, minQty: 100, discountPct: 20 },
    });
    expect(getEffectiveUnitPrice(t, 50).tierId).toBe(TIER_IDS.B2C);
    expect(getEffectiveUnitPrice(t, 100).tierId).toBe(TIER_IDS.MAYOREO);
  });

  it('qty = 0 o negativo → tratado como 1 (B2C)', () => {
    expect(getEffectiveUnitPrice(tiers, 0).tierId).toBe(TIER_IDS.B2C);
    expect(getEffectiveUnitPrice(tiers, -5).tierId).toBe(TIER_IDS.B2C);
  });
});

describe('pricingTiers — getLineTotal', () => {
  const tiers = buildFull();

  it('qty = 250 → subtotal 250 × 3150, savings vs base', () => {
    const r = getLineTotal(tiers, 250);
    expect(r.unitPrice).toBe(3150);
    expect(r.subtotal).toBe(787500); // 250 × 3150
    expect(r.baseTotal).toBe(875000); // 250 × 3500
    expect(r.savings).toBe(87500); // $875.00 ahorrados
  });

  it('qty = 1 → sin savings', () => {
    const r = getLineTotal(tiers, 1);
    expect(r.subtotal).toBe(3500);
    expect(r.savings).toBe(0);
  });

  it('qty = 501 → mayoreo', () => {
    const r = getLineTotal(tiers, 501);
    expect(r.unitPrice).toBe(2975);
    expect(r.tierId).toBe(TIER_IDS.MAYOREO);
    expect(r.subtotal).toBe(1490475); // 501 × 2975
  });
});

describe('pricingTiers — describeTierRanges', () => {
  it('ambos tiers → 3 rangos consecutivos', () => {
    const r = describeTierRanges(buildFull(), BASE);
    expect(r).toHaveLength(3);
    expect(r[0]).toMatchObject({ tierId: TIER_IDS.B2C, fromQty: 1, toQty: 99 });
    expect(r[1]).toMatchObject({ tierId: TIER_IDS.MEDIO_MAYOREO, fromQty: 100, toQty: 500 });
    expect(r[2]).toMatchObject({ tierId: TIER_IDS.MAYOREO, fromQty: 501, toQty: null });
  });

  it('solo medio → B2C + medio', () => {
    const t = buildPricingTiers({
      basePriceSubUnits: BASE,
      medioMayoreo: { enabled: true, minQty: 50, discountPct: 10 },
      mayoreo: { enabled: false },
    });
    const r = describeTierRanges(t, BASE);
    expect(r).toHaveLength(2);
    expect(r[1].toQty).toBe(null);
  });

  it('solo mayoreo → B2C + mayoreo', () => {
    const t = buildPricingTiers({
      basePriceSubUnits: BASE,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: true, minQty: 100, discountPct: 25 },
    });
    const r = describeTierRanges(t, BASE);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ tierId: TIER_IDS.B2C, toQty: 99 });
    expect(r[1]).toMatchObject({ tierId: TIER_IDS.MAYOREO, fromQty: 100, toQty: null });
  });

  it('pricingTiers null → solo B2C', () => {
    const r = describeTierRanges(null, BASE);
    expect(r).toHaveLength(1);
    expect(r[0].tierId).toBe(TIER_IDS.B2C);
  });
});
