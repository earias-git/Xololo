// XOLOLO ADR-013 PR B.5 — tests del motor de forecast.

const {
  forecastCommissionsForConsultant,
  projectRenewals,
  estimateGrowthCommission,
  SUBSCRIPTION_RATE,
  CXL_OVERRIDE_RATE,
  PLAN_PRICES,
  yearMonthOf,
} = require('./consultantForecast');

describe('Constantes sincronizadas con billingPlans', () => {
  test('Starter anual $2,028 / mensual $229', () => {
    expect(PLAN_PRICES.annual.unitAmount).toBe(202800);
    expect(PLAN_PRICES.monthly.unitAmount).toBe(22900);
  });
  test('Empresarial anual $3,588 / mensual $499', () => {
    expect(PLAN_PRICES.enterprise_annual.unitAmount).toBe(358800);
    expect(PLAN_PRICES.enterprise_monthly.unitAmount).toBe(49900);
  });
  test('SUBSCRIPTION_RATE 20%, CXL 5%', () => {
    expect(SUBSCRIPTION_RATE).toBe(0.2);
    expect(CXL_OVERRIDE_RATE).toBe(0.05);
  });
});

describe('projectRenewals', () => {
  const base = '2027-01-01T00:00:00Z';
  const future = '2028-01-01T00:00:00Z';

  test('mensual activo → 11 renovaciones en horizonte feb-27 a ene-28 (ene-28 excluyente)', () => {
    const r = projectRenewals({
      sub: { plan: 'monthly', status: 'active', currentPeriodEnd: '2027-02-10T00:00:00Z' },
      fromDate: base,
      toDate: future,
    });
    expect(r).toHaveLength(11);
    expect(r[0].dateIso.startsWith('2027-02')).toBe(true);
    expect(r[10].dateIso.startsWith('2027-12')).toBe(true);
    expect(r[0].amountSubunits).toBe(22900);
  });

  test('anual activo → 1 renovación en 12 meses (si cae dentro)', () => {
    const r = projectRenewals({
      sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-06-15T00:00:00Z' },
      fromDate: base,
      toDate: future,
    });
    expect(r).toHaveLength(1);
    expect(r[0].amountSubunits).toBe(202800);
    expect(r[0].dateIso.startsWith('2027-06')).toBe(true);
  });

  test('anual con renovación fuera del horizonte → 0', () => {
    const r = projectRenewals({
      sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2028-03-01T00:00:00Z' },
      fromDate: base,
      toDate: future,
    });
    expect(r).toHaveLength(0);
  });

  test('cancelAtPeriodEnd=true → solo la renovación actual, no más', () => {
    const r = projectRenewals({
      sub: {
        plan: 'monthly',
        status: 'active',
        currentPeriodEnd: '2027-02-10T00:00:00Z',
        cancelAtPeriodEnd: true,
      },
      fromDate: base,
      toDate: future,
    });
    expect(r).toHaveLength(1);
  });

  test('status canceled → 0 renovaciones', () => {
    const r = projectRenewals({
      sub: { plan: 'monthly', status: 'canceled', currentPeriodEnd: '2027-02-10T00:00:00Z' },
      fromDate: base,
      toDate: future,
    });
    expect(r).toHaveLength(0);
  });

  test('plan desconocido → 0', () => {
    const r = projectRenewals({
      sub: { plan: 'inventado', status: 'active', currentPeriodEnd: '2027-02-10T00:00:00Z' },
      fromDate: base,
      toDate: future,
    });
    expect(r).toHaveLength(0);
  });

  test('enterprise_annual → monto $3,588', () => {
    const r = projectRenewals({
      sub: {
        plan: 'enterprise_annual',
        status: 'active',
        currentPeriodEnd: '2027-03-15T00:00:00Z',
      },
      fromDate: base,
      toDate: future,
    });
    expect(r[0].amountSubunits).toBe(358800);
  });
});

describe('forecastCommissionsForConsultant — CX propio', () => {
  const fromDate = '2027-01-01T00:00:00Z';
  const toDate = '2028-01-01T00:00:00Z';

  test('portafolio vacío → months [] y totals 0', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [],
    });
    expect(r.months).toHaveLength(0);
    expect(r.totals.totalGrossSubunits).toBe(0);
  });

  test('1 seller Starter anual renovando en junio → $405.60 en 2027-06', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [
        {
          sellerUserId: 's1',
          sellerDisplayName: 'Mi Seller',
          sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-06-15T00:00:00Z' },
        },
      ],
    });
    // 20% × $2,028 = $405.60 = 40560 centavos
    expect(r.months).toHaveLength(1);
    expect(r.months[0].yearMonth).toBe('2027-06');
    expect(r.months[0].cxGrossSubunits).toBe(40560);
    expect(r.months[0].totalGrossSubunits).toBe(40560);
    expect(r.months[0].sellers[0].sellerUserId).toBe('s1');
    expect(r.months[0].sellers[0].concept).toBe('cx_subscription');
    expect(r.totals.totalGrossSubunits).toBe(40560);
  });

  test('1 seller mensual → 11 meses de $45.80 cada uno en horizonte', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [
        {
          sellerUserId: 's2',
          sub: { plan: 'monthly', status: 'active', currentPeriodEnd: '2027-02-10T00:00:00Z' },
        },
      ],
    });
    // 20% × $229 = $45.80 = 4580 centavos por mes
    expect(r.months).toHaveLength(11);
    r.months.forEach(m => expect(m.cxGrossSubunits).toBe(4580));
    expect(r.totals.totalGrossSubunits).toBe(4580 * 11);
  });

  test('portafolio mixto → agrupación correcta por mes', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [
        {
          sellerUserId: 's-annual-jun',
          sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-06-15T00:00:00Z' },
        },
        {
          sellerUserId: 's-annual-jun-2',
          sub: { plan: 'enterprise_annual', status: 'active', currentPeriodEnd: '2027-06-20T00:00:00Z' },
        },
      ],
    });
    // Junio junta 2 sellers anuales (Starter $405.60 + Emp $717.60) = $1,123.20
    const jun = r.months.find(m => m.yearMonth === '2027-06');
    // Starter 20% × $2,028 = 40560
    // Emp     20% × $3,588 = 71760
    expect(jun.cxGrossSubunits).toBe(40560 + 71760);
    expect(jun.sellers).toHaveLength(2);
  });

  test('seller con cancelAtPeriodEnd no cuenta post-renovación actual', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [
        {
          sellerUserId: 's-cancels',
          sub: {
            plan: 'monthly',
            status: 'active',
            currentPeriodEnd: '2027-02-10T00:00:00Z',
            cancelAtPeriodEnd: true,
          },
        },
      ],
    });
    expect(r.months).toHaveLength(1);
    expect(r.totals.totalGrossSubunits).toBe(4580);
  });
});

describe('forecastCommissionsForConsultant — CXL override 5%', () => {
  const fromDate = '2027-01-01T00:00:00Z';
  const toDate = '2028-01-01T00:00:00Z';

  test('Solo CXL subordinado — gana 5% sobre cada renovación', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [],
      cxlSubordinates: [
        {
          consultantUserId: 'cx-fernanda',
          consultantDisplayName: 'Fernanda G.',
          portfolio: [
            {
              sellerUserId: 's-opf-1',
              sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-06-15T00:00:00Z' },
            },
          ],
        },
      ],
    });
    // 5% × $2,028 = $101.40 = 10140
    const jun = r.months.find(m => m.yearMonth === '2027-06');
    expect(jun.cxlOverrideGrossSubunits).toBe(10140);
    expect(jun.cxGrossSubunits).toBe(0);
    expect(jun.totalGrossSubunits).toBe(10140);
    expect(jun.sellers[0].concept).toBe('cxl_override');
    expect(jun.sellers[0].viaConsultantUserId).toBe('cx-fernanda');
  });

  test('CXL con cartera PROPIA + subordinados → CX + CXL se suman', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [
        {
          sellerUserId: 's-propio',
          sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-06-10T00:00:00Z' },
        },
      ],
      cxlSubordinates: [
        {
          consultantUserId: 'cx-sub',
          portfolio: [
            {
              sellerUserId: 's-sub-opf',
              sub: {
                plan: 'enterprise_annual',
                status: 'active',
                currentPeriodEnd: '2027-06-20T00:00:00Z',
              },
            },
          ],
        },
      ],
    });
    const jun = r.months.find(m => m.yearMonth === '2027-06');
    // CX propio: 20% × $2,028 = 40560
    // CXL subord Emp: 5% × $3,588 = 17940
    expect(jun.cxGrossSubunits).toBe(40560);
    expect(jun.cxlOverrideGrossSubunits).toBe(17940);
    expect(jun.totalGrossSubunits).toBe(40560 + 17940);
    expect(r.totals.cxGrossSubunits).toBe(40560);
    expect(r.totals.cxlOverrideGrossSubunits).toBe(17940);
  });

  test('CXL con varios CX subordinados — suma todos', () => {
    const r = forecastCommissionsForConsultant({
      fromDate,
      toDate,
      portfolio: [],
      cxlSubordinates: [
        {
          consultantUserId: 'cx-a',
          portfolio: [
            {
              sellerUserId: 's-a',
              sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-04-10T00:00:00Z' },
            },
          ],
        },
        {
          consultantUserId: 'cx-b',
          portfolio: [
            {
              sellerUserId: 's-b',
              sub: { plan: 'annual', status: 'active', currentPeriodEnd: '2027-04-20T00:00:00Z' },
            },
          ],
        },
      ],
    });
    const abr = r.months.find(m => m.yearMonth === '2027-04');
    // 2 × 5% × $2,028 = 2 × 10140 = 20280
    expect(abr.cxlOverrideGrossSubunits).toBe(20280);
  });
});

describe('estimateGrowthCommission', () => {
  test('0 altas → 0', () => {
    const g = estimateGrowthCommission({ newSellersCount: 0, plan: 'annual' });
    expect(g.totalGrossSubunits).toBe(0);
  });

  test('3 altas Starter anual → 3 × $499 onboarding + 3 × 20% × $2,028', () => {
    const g = estimateGrowthCommission({ newSellersCount: 3, plan: 'annual' });
    expect(g.onboardingGrossSubunits).toBe(3 * 49900);
    // 3 × 20% × 202800 = 3 × 40560 = 121680
    expect(g.firstSubGrossSubunits).toBe(121680);
    expect(g.totalGrossSubunits).toBe(3 * 49900 + 121680);
  });

  test('1 alta Empresarial anual', () => {
    const g = estimateGrowthCommission({ newSellersCount: 1, plan: 'enterprise_annual' });
    expect(g.onboardingGrossSubunits).toBe(49900);
    expect(g.firstSubGrossSubunits).toBe(71760); // 20% × $3,588
  });

  test('plan desconocido → onboarding sí, suscripción 0', () => {
    const g = estimateGrowthCommission({ newSellersCount: 2, plan: 'inventado' });
    expect(g.onboardingGrossSubunits).toBe(2 * 49900);
    expect(g.firstSubGrossSubunits).toBe(0);
  });
});

describe('yearMonthOf', () => {
  test('ISO → YYYY-MM UTC', () => {
    expect(yearMonthOf('2027-06-15T18:00:00Z')).toBe('2027-06');
    expect(yearMonthOf('2027-01-01T00:00:00Z')).toBe('2027-01');
  });
  test('inválido → null', () => {
    expect(yearMonthOf('nope')).toBeNull();
  });
});
