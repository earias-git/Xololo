const {
  VALIDATION_ERRORS,
  validatePricingTiers,
  extractPricingTiersFromPatch,
} = require('./pricingTiersValidator');

describe('server/pricingTiersValidator — validatePricingTiers', () => {
  const validShape = () => ({
    enabled: true,
    basePrice: 3500,
    medioMayoreo: { enabled: true, minQty: 100, discountPct: 10, unitPrice: 3150 },
    mayoreo: { enabled: true, minQty: 501, discountPct: 15, unitPrice: 2975 },
  });

  it('shape válido → sin errores', () => {
    expect(validatePricingTiers(validShape())).toEqual([]);
  });

  it('null / undefined → sin errores (seller no configuró tiers)', () => {
    expect(validatePricingTiers(null)).toEqual([]);
    expect(validatePricingTiers(undefined)).toEqual([]);
  });

  it('enabled=false → sin errores (tiers apagados)', () => {
    expect(validatePricingTiers({ enabled: false })).toEqual([]);
  });

  it('shape no-objeto → SHAPE_INVALID', () => {
    const errors = validatePricingTiers('not an object');
    expect(errors).toContainEqual({ field: 'root', code: VALIDATION_ERRORS.SHAPE_INVALID });
  });

  it('array en lugar de objeto → SHAPE_INVALID', () => {
    const errors = validatePricingTiers([1, 2, 3]);
    expect(errors).toContainEqual({ field: 'root', code: VALIDATION_ERRORS.SHAPE_INVALID });
  });

  it('enabled sin basePrice → BASE_PRICE_MISSING', () => {
    const errors = validatePricingTiers({
      enabled: true,
      medioMayoreo: { enabled: true, minQty: 100, discountPct: 10 },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({ field: 'basePrice', code: VALIDATION_ERRORS.BASE_PRICE_MISSING });
  });

  it('ningún tier enabled + enabled=true → NO_TIER_ENABLED', () => {
    const errors = validatePricingTiers({
      enabled: true,
      basePrice: 3500,
      medioMayoreo: { enabled: false },
      mayoreo: { enabled: false },
    });
    expect(errors).toContainEqual({ field: 'root', code: VALIDATION_ERRORS.NO_TIER_ENABLED });
  });

  it('discount > 99 → DISCOUNT_OUT_OF_RANGE', () => {
    const s = validShape();
    s.medioMayoreo.discountPct = 150;
    const errors = validatePricingTiers(s);
    expect(errors).toContainEqual({
      field: 'medioMayoreo.discountPct',
      code: VALIDATION_ERRORS.DISCOUNT_OUT_OF_RANGE,
    });
  });

  it('minQty = 1 → MIN_QTY_INVALID', () => {
    const s = validShape();
    s.medioMayoreo.minQty = 1;
    const errors = validatePricingTiers(s);
    expect(errors).toContainEqual({
      field: 'medioMayoreo.minQty',
      code: VALIDATION_ERRORS.MIN_QTY_INVALID,
    });
  });

  it('mayoreo.minQty igual a medio.minQty → MAYOREO_MIN_QTY_NOT_GREATER', () => {
    const s = validShape();
    s.mayoreo.minQty = 100;
    const errors = validatePricingTiers(s);
    expect(errors).toContainEqual({
      field: 'mayoreo.minQty',
      code: VALIDATION_ERRORS.MAYOREO_MIN_QTY_NOT_GREATER,
    });
  });

  it('mayoreo.discountPct < medio.discountPct → MAYOREO_DISCOUNT_SMALLER', () => {
    const s = validShape();
    s.mayoreo.discountPct = 5;
    const errors = validatePricingTiers(s);
    expect(errors).toContainEqual({
      field: 'mayoreo.discountPct',
      code: VALIDATION_ERRORS.MAYOREO_DISCOUNT_SMALLER,
    });
  });
});

describe('server/pricingTiersValidator — extractPricingTiersFromPatch', () => {
  it('extrae de publicData.pricingTiers directo', () => {
    const patch = { publicData: { pricingTiers: { enabled: false } } };
    expect(extractPricingTiersFromPatch(patch)).toEqual({ enabled: false });
  });

  it('extrae de attributes.publicData.pricingTiers', () => {
    const patch = { attributes: { publicData: { pricingTiers: { enabled: true, basePrice: 1 } } } };
    expect(extractPricingTiersFromPatch(patch)).toEqual({ enabled: true, basePrice: 1 });
  });

  it('patch sin pricingTiers → undefined (no hay nada que validar)', () => {
    expect(extractPricingTiersFromPatch({ publicData: { foo: 'bar' } })).toBeUndefined();
    expect(extractPricingTiersFromPatch({})).toBeUndefined();
    expect(extractPricingTiersFromPatch(null)).toBeUndefined();
  });

  it('publicData.pricingTiers = null → retorna null (seller limpia los tiers)', () => {
    const patch = { publicData: { pricingTiers: null } };
    expect(extractPricingTiersFromPatch(patch)).toBeNull();
  });
});
