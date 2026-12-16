// XOLOLO 2026-12-16 — tests motor retenciones. Cubre los 7 personas
// canónicos de la tabla + exentos + franja fronteriza + feature flag
// PM-IVA + agregación mensual.

import {
  SELLER_TYPES,
  IVA_RATES,
  RETENTION_RATES,
  FEATURE_FLAGS_DEFAULTS,
  VALIDATION_ERRORS,
  calculateOrderWithholdings,
  aggregateForMonthlyCFDI,
  isValidRFC,
  resolveRateKey,
} from './withholdings';

// Helper: construye input válido base; overrides parciales por test.
const makeInput = (overrides = {}) => ({
  listingPriceSubUnits: 100000, // $1,000.00 MXN
  listingIvaRate: IVA_RATES.GENERAL, // 16%
  sellerProfile: { type: SELLER_TYPES.STORE_PF, hasValidRfc: true },
  xololoCommissionSubUnits: 9000, // 9% flat de ejemplo
  ...overrides,
});

describe('withholdings — tabla canónica 2027', () => {
  // ─────────────────────────────────────────────────────────────────
  // Store PF con RFC — regla base
  // ─────────────────────────────────────────────────────────────────
  it('store PF con RFC: 2.5% ISR + 50% del IVA 16% (= 8% efectivo)', () => {
    const r = calculateOrderWithholdings(makeInput());
    expect(r.valid).toBe(true);
    // IVA cobrado al buyer: $1,000 × 0.16 = $160.00
    expect(r.breakdown.ivaChargedToBuyerSubUnits).toBe(16000);
    expect(r.breakdown.buyerPaysListingSubUnits).toBe(116000);
    // IVA retenido: 50% de $160 = $80
    expect(r.breakdown.ivaRetainedSubUnits).toBe(8000);
    // ISR retenido: 2.5% de $1,000 = $25
    expect(r.breakdown.isrRetainedSubUnits).toBe(2500);
    expect(r.breakdown.totalRetainedSubUnits).toBe(10500);
    // Comisión Xololo $90 + IVA 16% = $104.40
    expect(r.breakdown.xololoCommissionTotalSubUnits).toBe(10440);
    // Neto seller: $1,160 - $80 - $25 - $104.40 = $950.60
    expect(r.breakdown.sellerNetSubUnits).toBe(95060);
  });

  // ─────────────────────────────────────────────────────────────────
  // Store PF sin RFC — tasas punitivas
  // ─────────────────────────────────────────────────────────────────
  it('store PF sin RFC: 20% ISR + 100% IVA', () => {
    const r = calculateOrderWithholdings(
      makeInput({ sellerProfile: { type: SELLER_TYPES.STORE_PF, hasValidRfc: false } })
    );
    // Todo el IVA se retiene
    expect(r.breakdown.ivaRetainedSubUnits).toBe(16000);
    // 20% ISR = $200
    expect(r.breakdown.isrRetainedSubUnits).toBe(20000);
  });

  // ─────────────────────────────────────────────────────────────────
  // Store PM con RFC — flag OFF por defecto NO retiene IVA
  // ─────────────────────────────────────────────────────────────────
  it('store PM con RFC default flag OFF: solo ISR 2.5%, IVA = 0', () => {
    const r = calculateOrderWithholdings(
      makeInput({ sellerProfile: { type: SELLER_TYPES.STORE_PM, hasValidRfc: true } })
    );
    expect(r.breakdown.isrRetainedSubUnits).toBe(2500);
    expect(r.breakdown.ivaRetainedSubUnits).toBe(0); // flag OFF — safe default
    expect(r.breakdown.ivaRetentionPct).toBe(0);
    expect(r.breakdown.flagsApplied.withholdIvaFromPM).toBe(false);
  });

  it('store PM con RFC flag ON: retiene 50% IVA + 2.5% ISR', () => {
    const r = calculateOrderWithholdings(
      makeInput({
        sellerProfile: { type: SELLER_TYPES.STORE_PM, hasValidRfc: true },
        featureFlags: { withholdIvaFromPM: true },
      })
    );
    expect(r.breakdown.ivaRetainedSubUnits).toBe(8000);
    expect(r.breakdown.isrRetainedSubUnits).toBe(2500);
  });

  it('store PM sin RFC flag ON: 100% IVA + 20% ISR', () => {
    const r = calculateOrderWithholdings(
      makeInput({
        sellerProfile: { type: SELLER_TYPES.STORE_PM, hasValidRfc: false },
        featureFlags: { withholdIvaFromPM: true },
      })
    );
    expect(r.breakdown.ivaRetainedSubUnits).toBe(16000);
    expect(r.breakdown.isrRetainedSubUnits).toBe(20000);
  });

  // ─────────────────────────────────────────────────────────────────
  // casual_reseller — exento total
  // ─────────────────────────────────────────────────────────────────
  it('casual_reseller: sin IVA, sin ISR, sin retención', () => {
    const r = calculateOrderWithholdings(
      makeInput({
        listingIvaRate: IVA_RATES.EXEMPT,
        sellerProfile: { type: SELLER_TYPES.CASUAL_RESELLER, hasValidRfc: false },
        xololoCommissionSubUnits: 2000, // SM comisión 2% primer tramo
      })
    );
    expect(r.valid).toBe(true);
    expect(r.breakdown.ivaChargedToBuyerSubUnits).toBe(0);
    expect(r.breakdown.buyerPaysListingSubUnits).toBe(100000); // precio sin IVA
    expect(r.breakdown.ivaRetainedSubUnits).toBe(0);
    expect(r.breakdown.isrRetainedSubUnits).toBe(0);
    // Comisión SM 2% + IVA 16% de la comisión = $23.20
    expect(r.breakdown.xololoCommissionTotalSubUnits).toBe(2320);
    // Seller neto: $1,000 - $23.20 = $976.80
    expect(r.breakdown.sellerNetSubUnits).toBe(97680);
  });

  it('casual_reseller con tasa IVA no-exempt → error de validación', () => {
    const r = calculateOrderWithholdings(
      makeInput({
        listingIvaRate: IVA_RATES.GENERAL,
        sellerProfile: { type: SELLER_TYPES.CASUAL_RESELLER, hasValidRfc: false },
      })
    );
    expect(r.valid).toBe(false);
    expect(r.errors).toContain(VALIDATION_ERRORS.INCONSISTENT_IVA_FOR_EXEMPT_LISTING);
  });

  // ─────────────────────────────────────────────────────────────────
  // Franja fronteriza IVA 8%
  // ─────────────────────────────────────────────────────────────────
  it('store PF con RFC en franja fronteriza: IVA 8%, retiene 50% = 4% efectivo', () => {
    const r = calculateOrderWithholdings(
      makeInput({ listingIvaRate: IVA_RATES.FRONTIER })
    );
    // IVA cobrado: $1,000 × 0.08 = $80
    expect(r.breakdown.ivaChargedToBuyerSubUnits).toBe(8000);
    // Retenido: 50% = $40
    expect(r.breakdown.ivaRetainedSubUnits).toBe(4000);
    // ISR sigue 2.5% sobre precio sin IVA
    expect(r.breakdown.isrRetainedSubUnits).toBe(2500);
  });

  // ─────────────────────────────────────────────────────────────────
  // Producto exento Art. 9 LIVA (libros, alimentos no procesados)
  // ─────────────────────────────────────────────────────────────────
  it('store PF con RFC vendiendo producto exento Art. 9: ISR sí, IVA no', () => {
    const r = calculateOrderWithholdings(
      makeInput({ listingIvaRate: IVA_RATES.EXEMPT })
    );
    expect(r.breakdown.ivaChargedToBuyerSubUnits).toBe(0);
    expect(r.breakdown.ivaRetainedSubUnits).toBe(0);
    // ISR corre normal — la exención es del IVA, no del ISR
    expect(r.breakdown.isrRetainedSubUnits).toBe(2500);
  });

  it('store PF tasa 0% (alimentos, medicinas): base IVA retención = 0', () => {
    const r = calculateOrderWithholdings(makeInput({ listingIvaRate: IVA_RATES.ZERO }));
    expect(r.breakdown.ivaChargedToBuyerSubUnits).toBe(0);
    expect(r.breakdown.ivaRetainedSubUnits).toBe(0);
    expect(r.breakdown.isrRetainedSubUnits).toBe(2500);
  });

  // ─────────────────────────────────────────────────────────────────
  // Extranjero sin EP y cuenta extranjera — siempre 100% IVA
  // ─────────────────────────────────────────────────────────────────
  it('foreign_no_ep: retiene 100% del IVA, sin ISR', () => {
    const r = calculateOrderWithholdings(
      makeInput({ sellerProfile: { type: SELLER_TYPES.FOREIGN_NO_EP, hasValidRfc: false } })
    );
    expect(r.breakdown.ivaRetainedSubUnits).toBe(16000);
    expect(r.breakdown.isrRetainedSubUnits).toBe(0);
  });

  it('foreign_bank: retiene 100% del IVA (LIF 2027 Art. 25-IX-c)', () => {
    const r = calculateOrderWithholdings(
      makeInput({ sellerProfile: { type: SELLER_TYPES.FOREIGN_BANK, hasValidRfc: true } })
    );
    expect(r.breakdown.ivaRetainedSubUnits).toBe(16000);
  });
});

describe('withholdings — validaciones', () => {
  it('precio no positivo → error', () => {
    const r = calculateOrderWithholdings(makeInput({ listingPriceSubUnits: 0 }));
    expect(r.valid).toBe(false);
    expect(r.errors).toContain(VALIDATION_ERRORS.PRICE_NOT_POSITIVE);
  });

  it('tasa IVA inválida → error', () => {
    const r = calculateOrderWithholdings(makeInput({ listingIvaRate: 0.12 }));
    expect(r.valid).toBe(false);
    expect(r.errors).toContain(VALIDATION_ERRORS.INVALID_IVA_RATE);
  });

  it('tipo seller desconocido → error', () => {
    const r = calculateOrderWithholdings(
      makeInput({ sellerProfile: { type: 'weird', hasValidRfc: true } })
    );
    expect(r.valid).toBe(false);
    expect(r.errors).toContain(VALIDATION_ERRORS.INVALID_SELLER_TYPE);
  });

  it('RFC formato inválido con hasValidRfc=true → error', () => {
    const r = calculateOrderWithholdings(
      makeInput({
        sellerProfile: { type: SELLER_TYPES.STORE_PF, hasValidRfc: true, rfc: '123' },
      })
    );
    expect(r.valid).toBe(false);
    expect(r.errors).toContain(VALIDATION_ERRORS.RFC_FORMAT);
  });
});

describe('withholdings — resolveRateKey', () => {
  it('mapea 7 personas canónicos sin ambigüedad', () => {
    expect(
      resolveRateKey({ type: SELLER_TYPES.CASUAL_RESELLER, hasValidRfc: false })
    ).toBe(SELLER_TYPES.CASUAL_RESELLER);
    expect(resolveRateKey({ type: SELLER_TYPES.STORE_PF, hasValidRfc: true })).toBe(
      'STORE_PF_WITH_RFC'
    );
    expect(resolveRateKey({ type: SELLER_TYPES.STORE_PF, hasValidRfc: false })).toBe(
      'STORE_PF_WITHOUT_RFC'
    );
    expect(resolveRateKey({ type: SELLER_TYPES.STORE_PM, hasValidRfc: true })).toBe(
      'STORE_PM_WITH_RFC'
    );
    expect(resolveRateKey({ type: SELLER_TYPES.STORE_PM, hasValidRfc: false })).toBe(
      'STORE_PM_WITHOUT_RFC'
    );
    expect(
      resolveRateKey({ type: SELLER_TYPES.FOREIGN_NO_EP, hasValidRfc: false })
    ).toBe(SELLER_TYPES.FOREIGN_NO_EP);
    expect(resolveRateKey({ type: SELLER_TYPES.FOREIGN_BANK, hasValidRfc: true })).toBe(
      SELLER_TYPES.FOREIGN_BANK
    );
  });
});

describe('withholdings — RFC validator', () => {
  it('PF: 13 chars válidos', () => {
    expect(isValidRFC('ARAE720615AB1', SELLER_TYPES.STORE_PF)).toBe(true);
  });
  it('PM: 12 chars válidos', () => {
    expect(isValidRFC('XOL251116AB1', SELLER_TYPES.STORE_PM)).toBe(true);
  });
  it('PF recibiendo RFC de 12 chars → invalido', () => {
    expect(isValidRFC('XOL251116AB1', SELLER_TYPES.STORE_PF)).toBe(false);
  });
  it('vacío o null → false', () => {
    expect(isValidRFC('', SELLER_TYPES.STORE_PF)).toBe(false);
    expect(isValidRFC(null, SELLER_TYPES.STORE_PF)).toBe(false);
  });
});

describe('withholdings — agregación mensual CFDI', () => {
  it('suma los campos canónicos por seller', () => {
    const b1 = calculateOrderWithholdings(makeInput()).breakdown;
    const b2 = calculateOrderWithholdings(
      makeInput({ listingPriceSubUnits: 50000 })
    ).breakdown;
    const agg = aggregateForMonthlyCFDI([b1, b2]);
    expect(agg.orders).toBe(2);
    expect(agg.totalGrossIncomeSubUnits).toBe(150000);
    expect(agg.totalIvaChargedSubUnits).toBe(24000); // 16000 + 8000
    expect(agg.totalIvaRetainedSubUnits).toBe(12000); // 8000 + 4000
    expect(agg.totalIsrRetainedSubUnits).toBe(3750); // 2500 + 1250
    expect(agg.totalRetainedSubUnits).toBe(15750);
  });

  it('array vacío → null', () => {
    expect(aggregateForMonthlyCFDI([])).toBeNull();
    expect(aggregateForMonthlyCFDI(null)).toBeNull();
  });
});

describe('withholdings — snapshot tabla canónica', () => {
  // Protege la tabla contra ediciones accidentales. Si este test falla
  // es porque se tocó una tasa — requiere ADR + opinión fiscalista.
  it('RETENTION_RATES sigue siendo la tabla LOCKED 2027', () => {
    expect(RETENTION_RATES).toMatchSnapshot();
  });

  it('FEATURE_FLAGS_DEFAULTS mantiene withholdIvaFromPM=false', () => {
    expect(FEATURE_FLAGS_DEFAULTS.withholdIvaFromPM).toBe(false);
  });
});
