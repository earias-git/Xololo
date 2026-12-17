// XOLOLO ADR-013 PR B — tests del motor de comisiones.

const {
  computeCommissionsForSale,
  SUBSCRIPTION_RATE,
  CXL_OVERRIDE_RATE,
  DEFAULT_ONBOARDING_AMOUNT_SUBUNITS,
  IVA_RATE,
  SALE_TYPES,
  CONCEPTS,
  RETENTION_TABLE,
  validateSplit,
  distributePool,
} = require('./consultantCommissions');

// Consultores de prueba
const cxFactura = {
  userId: 'cx-fernanda',
  modoPago: 'factura',
  tipoPersona: 'PF',
  role: 'CX',
};
const cxHonorarios = {
  userId: 'cx-enrique',
  modoPago: 'honorarios',
  tipoPersona: 'PF',
  role: 'CX',
};
const cxAsimilado = {
  userId: 'cx-mario',
  modoPago: 'asimilado',
  tipoPersona: 'PF',
  role: 'CX',
};
const cxComision = {
  userId: 'cx-carlos',
  modoPago: 'comision',
  tipoPersona: 'PF',
  role: 'CX',
};
const cxlFactura = {
  userId: 'cxl-rocio',
  modoPago: 'factura',
  tipoPersona: 'PF',
  role: 'CXL',
};

// ---------------------------------------------------------------------
// Constantes LOCKED
// ---------------------------------------------------------------------

describe('Constantes LOCKED — ADR-013', () => {
  test('SUBSCRIPTION_RATE = 20%', () => {
    expect(SUBSCRIPTION_RATE).toBe(0.2);
  });
  test('CXL_OVERRIDE_RATE = 5%', () => {
    expect(CXL_OVERRIDE_RATE).toBe(0.05);
  });
  test('DEFAULT_ONBOARDING = $499 = 49900 centavos', () => {
    expect(DEFAULT_ONBOARDING_AMOUNT_SUBUNITS).toBe(49900);
  });
  test('IVA_RATE = 16%', () => {
    expect(IVA_RATE).toBe(0.16);
  });
  test('tabla de retenciones: factura sin retención, honorarios 10% ISR + 2/3 IVA', () => {
    expect(RETENTION_TABLE.factura.isrRate).toBe(0);
    expect(RETENTION_TABLE.factura.ivaRetentionFraction).toBe(0);
    expect(RETENTION_TABLE.factura.autoInvoiceVia).toBe('gigstack');
    expect(RETENTION_TABLE.honorarios.isrRate).toBe(0.1);
    expect(RETENTION_TABLE.honorarios.ivaRetentionFraction).toBeCloseTo(2 / 3, 5);
    expect(RETENTION_TABLE.asimilado.refineLater).toBe(true);
    expect(RETENTION_TABLE.comision.isrRate).toBe(0.1);
  });
});

// ---------------------------------------------------------------------
// Suscripción — casos canónicos
// ---------------------------------------------------------------------

describe('computeCommissionsForSale — subscription', () => {
  test('Starter anual $1,188 sin CXL, CX con factura → 20% al CX', () => {
    const { entries, totals } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800, // $1,188.00
      cx: cxFactura,
    });
    expect(entries).toHaveLength(1);
    const e = entries[0];
    expect(e.consultantUserId).toBe('cx-fernanda');
    expect(e.concept).toBe(CONCEPTS.SUBSCRIPTION);
    expect(e.basis).toBe('cx_full');
    expect(e.grossCommissionSubunits).toBe(23760); // $237.60
    // Factura: Xololo paga el monto nominal; consultor desglosa IVA.
    // Base = 237.60 / 1.16 = 204.83
    expect(e.baseSubunits).toBe(20483);
    expect(e.ivaChargedSubunits).toBe(3277); // 23760 - 20483
    expect(e.retentionIsrSubunits).toBe(0);
    expect(e.retentionIvaSubunits).toBe(0);
    expect(e.netPayableSubunits).toBe(23760);
    expect(e.autoInvoiceVia).toBe('gigstack');

    expect(totals.grossCommissionSubunits).toBe(23760);
    expect(totals.netPayableSubunits).toBe(23760);
  });

  test('CX con honorarios → retiene 10% ISR + 2/3 IVA', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxHonorarios,
    });
    const e = entries[0];
    expect(e.modoPago).toBe('honorarios');
    expect(e.grossCommissionSubunits).toBe(23760);
    expect(e.baseSubunits).toBe(20483);
    expect(e.ivaChargedSubunits).toBe(3277);
    // ISR = 10% × 20483 = 2048.30 → redondeo 2048
    expect(e.retentionIsrSubunits).toBe(2048);
    // IVA retenido = 2/3 × 3277 = 2184.67 → redondeo 2185
    expect(e.retentionIvaSubunits).toBe(2185);
    // Neto = 23760 - 2048 - 2185 = 19527
    expect(e.netPayableSubunits).toBe(19527);
    expect(e.autoInvoiceVia).toBeNull();
  });

  test('CX con asimilado → marca refineLater (tabla ISR 96 pendiente)', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxAsimilado,
    });
    const e = entries[0];
    expect(e.modoPago).toBe('asimilado');
    expect(e.ivaChargedSubunits).toBe(0); // asimilado no desglosa IVA
    expect(e.baseSubunits).toBe(23760);
    expect(e.refineLater).toBe(true);
  });

  test('CX con comisión mercantil = mismo trato que honorarios', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxComision,
    });
    const e = entries[0];
    expect(e.retentionIsrSubunits).toBe(2048);
    expect(e.retentionIvaSubunits).toBe(2185);
  });
});

// ---------------------------------------------------------------------
// CXL — líder gana 5% extra
// ---------------------------------------------------------------------

describe('computeCommissionsForSale — CXL override', () => {
  test('CX + CXL en suscripción → 2 entries, CXL con 5% independiente', () => {
    const { entries, totals } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxFactura,
      cxl: cxlFactura,
    });
    expect(entries).toHaveLength(2);
    const sub = entries.find(e => e.concept === CONCEPTS.SUBSCRIPTION);
    const cxlOv = entries.find(e => e.concept === CONCEPTS.CXL_OVERRIDE);
    expect(sub.grossCommissionSubunits).toBe(23760); // 20%
    // CXL: 5% × 118800 = 5940
    expect(cxlOv.grossCommissionSubunits).toBe(5940);
    expect(cxlOv.basis).toBe('cxl_leader');
    expect(cxlOv.consultantUserId).toBe('cxl-rocio');
    // Total Xololo paga = 25% del bruto (ADR-013 §3)
    expect(totals.grossCommissionSubunits).toBe(23760 + 5940);
  });

  test('CXL NO reduce el 20% del CX (son pagos independientes)', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxFactura,
      cxl: cxlFactura,
    });
    const sub = entries.find(e => e.concept === CONCEPTS.SUBSCRIPTION);
    expect(sub.grossCommissionSubunits).toBe(23760);
  });
});

// ---------------------------------------------------------------------
// Split entre dos CX (override OPS)
// ---------------------------------------------------------------------

describe('computeCommissionsForSale — subscription split', () => {
  test('Split 60/40 entre dos CX de la suscripción', () => {
    const { entries, totals } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxFactura,
      subscriptionSplit: [
        { consultant: cxFactura, pct: 60 },
        { consultant: cxHonorarios, pct: 40 },
      ],
    });
    expect(entries).toHaveLength(2);
    // Pool = 23760. 60% = 14256. 40% = 9504 (remainder garantiza suma exacta).
    expect(entries[0].grossCommissionSubunits).toBe(14256);
    expect(entries[1].grossCommissionSubunits).toBe(9504);
    expect(
      entries[0].grossCommissionSubunits + entries[1].grossCommissionSubunits
    ).toBe(23760);
    expect(entries[0].basis).toBe('cx_split');
    expect(totals.grossCommissionSubunits).toBe(23760);
  });

  test('Split 50/50 con remainder absorbido por último', () => {
    // Pool con imparidad para forzar redondeo diferente.
    const { entries, totals } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 123457, // 20% = 24691.4 → 24691
      cx: cxFactura,
      subscriptionSplit: [
        { consultant: cxFactura, pct: 50 },
        { consultant: cxHonorarios, pct: 50 },
      ],
    });
    // 50% × 24691 = 12345.5 → 12346 ; último = 24691 - 12346 = 12345
    expect(entries[0].grossCommissionSubunits).toBe(12346);
    expect(entries[1].grossCommissionSubunits).toBe(12345);
    // La suma debe ser exactamente el pool, sin pérdida de centavos.
    expect(
      entries[0].grossCommissionSubunits + entries[1].grossCommissionSubunits
    ).toBe(totals.grossCommissionSubunits);
  });

  test('Split + CXL: el 5% del CXL NO se splittea', () => {
    const { entries, totals } = computeCommissionsForSale({
      saleType: 'subscription',
      grossSaleSubunits: 118800,
      cx: cxFactura,
      cxl: cxlFactura,
      subscriptionSplit: [
        { consultant: cxFactura, pct: 70 },
        { consultant: cxHonorarios, pct: 30 },
      ],
    });
    expect(entries).toHaveLength(3);
    const cxlOv = entries.find(e => e.concept === CONCEPTS.CXL_OVERRIDE);
    expect(cxlOv.grossCommissionSubunits).toBe(5940); // 5% completo
    // Totales = 25% del bruto, split irrelevante para el CXL
    expect(totals.grossCommissionSubunits).toBe(23760 + 5940);
  });

  test('Split con pct que no suma 100 → lanza', () => {
    expect(() =>
      computeCommissionsForSale({
        saleType: 'subscription',
        grossSaleSubunits: 118800,
        cx: cxFactura,
        subscriptionSplit: [
          { consultant: cxFactura, pct: 60 },
          { consultant: cxHonorarios, pct: 30 }, // suma 90
        ],
      })
    ).toThrow(/100/);
  });

  test('Split con beneficiario sin userId → lanza', () => {
    expect(() =>
      computeCommissionsForSale({
        saleType: 'subscription',
        grossSaleSubunits: 118800,
        cx: cxFactura,
        subscriptionSplit: [{ consultant: { modoPago: 'factura' }, pct: 100 }],
      })
    ).toThrow(/userId/);
  });
});

// ---------------------------------------------------------------------
// Onboarding — pago fijo $499
// ---------------------------------------------------------------------

describe('computeCommissionsForSale — onboarding', () => {
  test('Onboarding con CX único → $499 con desglose IVA factura', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'onboarding',
      grossSaleSubunits: 0, // ignorado
      cx: cxFactura,
    });
    expect(entries).toHaveLength(1);
    const e = entries[0];
    expect(e.concept).toBe(CONCEPTS.ONBOARDING);
    expect(e.basis).toBe('onboarding_full');
    expect(e.grossCommissionSubunits).toBe(49900);
    // Base = 49900 / 1.16 = 43017.24 → 43017
    expect(e.baseSubunits).toBe(43017);
    expect(e.ivaChargedSubunits).toBe(6883);
  });

  test('Onboarding splitteado 70/30 (asesoría de otro consultor)', () => {
    const { entries, totals } = computeCommissionsForSale({
      saleType: 'onboarding',
      grossSaleSubunits: 0,
      cx: cxFactura,
      onboardingSplit: [
        { consultant: cxFactura, pct: 70 },
        { consultant: cxHonorarios, pct: 30 },
      ],
    });
    expect(entries).toHaveLength(2);
    // 70% × 49900 = 34930. 30% × 49900 = 14970.
    expect(entries[0].grossCommissionSubunits).toBe(34930);
    expect(entries[1].grossCommissionSubunits).toBe(14970);
    expect(totals.grossCommissionSubunits).toBe(49900);
    expect(entries[0].basis).toBe('onboarding_split');
  });

  test('Onboarding con monto override por caller (env en PR D)', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'onboarding',
      grossSaleSubunits: 0,
      cx: cxFactura,
      onboardingAmountSubunits: 60000, // $600 si cambia la tabla
    });
    expect(entries[0].grossCommissionSubunits).toBe(60000);
  });

  test('Onboarding NO genera cxl_override aunque pasen CXL (ADR-013 §5)', () => {
    const { entries } = computeCommissionsForSale({
      saleType: 'onboarding',
      grossSaleSubunits: 0,
      cx: cxFactura,
      cxl: cxlFactura,
    });
    expect(entries).toHaveLength(1);
    expect(entries.find(e => e.concept === CONCEPTS.CXL_OVERRIDE)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------
// Validaciones de entrada
// ---------------------------------------------------------------------

describe('Validaciones', () => {
  test('cx.userId requerido', () => {
    expect(() =>
      computeCommissionsForSale({
        saleType: 'subscription',
        grossSaleSubunits: 100000,
        cx: { modoPago: 'factura' },
      })
    ).toThrow(/userId/);
  });

  test('saleType inválido', () => {
    expect(() =>
      computeCommissionsForSale({
        saleType: 'otra_cosa',
        grossSaleSubunits: 100000,
        cx: cxFactura,
      })
    ).toThrow(/saleType/);
  });

  test('subscription con grossSaleSubunits <= 0 → lanza', () => {
    expect(() =>
      computeCommissionsForSale({
        saleType: 'subscription',
        grossSaleSubunits: 0,
        cx: cxFactura,
      })
    ).toThrow(/grossSale/);
  });

  test('modoPago desconocido → lanza', () => {
    expect(() =>
      computeCommissionsForSale({
        saleType: 'subscription',
        grossSaleSubunits: 118800,
        cx: { userId: 'x', modoPago: 'inventado' },
      })
    ).toThrow(/modoPago/);
  });
});

// ---------------------------------------------------------------------
// Helpers expuestos
// ---------------------------------------------------------------------

describe('distributePool — precisión exacta', () => {
  test('la suma de shares es exactamente el pool (remainder a last)', () => {
    const splits = [
      { consultant: cxFactura, pct: 33.333 },
      { consultant: cxHonorarios, pct: 33.333 },
      { consultant: cxComision, pct: 33.334 },
    ];
    const shares = distributePool(10000, splits);
    const sum = shares.reduce((a, s) => a + s.shareSubunits, 0);
    expect(sum).toBe(10000);
  });
});

describe('validateSplit', () => {
  test('acepta 100 exacto', () => {
    expect(() =>
      validateSplit([
        { consultant: cxFactura, pct: 40 },
        { consultant: cxHonorarios, pct: 60 },
      ])
    ).not.toThrow();
  });
  test('acepta vacío o null (= sin split, usar default)', () => {
    expect(() => validateSplit(null)).not.toThrow();
    expect(() => validateSplit([])).not.toThrow();
  });
});
