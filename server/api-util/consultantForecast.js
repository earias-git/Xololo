// XOLOLO ADR-013 PR B.5 — Motor PURO de proyección de comisiones.
//
// Dashboard del consultor + admin: muestra comisiones esperadas en los
// próximos 12 meses sin asumir churn, para que el consultor vea su
// flujo y pueda planear.
//
// Sin side-effects: recibe el portafolio precargado (lista de sellers
// con su suscripción) y devuelve la proyección mes a mes.
//
// Reglas (ADR-013 §3 PR B.5):
//   - sub anual   → comisión bruta del 20% EN EL MES en que renueva
//                   (no amortizada mensual).
//   - sub mensual → 20% del cobro cada mes.
//   - CXL agregado: si el consultor es CXL, los sellers de sus CX
//     subordinados contribuyen 5% × bruto cobrado en su mes.
//   - Onboarding: NO forma parte de la proyección de renovación
//     (solo aplica a growth estimate — función separada).
//   - Monto reportado: BRUTO (antes de retenciones). El neto se ve
//     en el ciclo real de pago (PR D).
//
// Precisión: subunits (centavos MXN). Agrupación por mes 'YYYY-MM'.

// ---------------------------------------------------------------------
// Canónicos (sincronizados con billingPlans.js y ADR-013)
// ---------------------------------------------------------------------

const SUBSCRIPTION_RATE = 0.2;
const CXL_OVERRIDE_RATE = 0.05;

// Planes canónicos — fallback cuando el caller no incluye precio
// explícito. Si billingPlans.js cambia, actualizar aquí también.
const PLAN_PRICES = {
  annual: { unitAmount: 202800, interval: 'year' },           // Starter anual $2,028
  monthly: { unitAmount: 22900, interval: 'month' },          // Starter mensual $229
  enterprise_annual: { unitAmount: 358800, interval: 'year' },// Empresarial anual $3,588
  enterprise_monthly: { unitAmount: 49900, interval: 'month' }, // Empresarial mensual $499
};

const round = n => Math.round(n);

const yearMonthOf = isoOrDate => {
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

const addMonthsUtc = (date, months) => {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
};

const addYearsUtc = (date, years) => {
  const d = new Date(date);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d;
};

// ---------------------------------------------------------------------
// Proyección por suscripción
// ---------------------------------------------------------------------

/**
 * Dado un seller + su suscripción, devuelve las fechas de cobro
 * esperadas dentro de [fromDate, toDate). NO asume churn: si
 * cancelAtPeriodEnd=true, NO genera renovaciones posteriores al
 * currentPeriodEnd.
 */
const projectRenewals = ({ sub, fromDate, toDate }) => {
  if (!sub?.currentPeriodEnd) return [];
  if (sub.status && !['active', 'past_due', 'trialing'].includes(sub.status)) {
    return [];
  }
  const planInfo = PLAN_PRICES[sub.plan];
  if (!planInfo) return [];

  const from = new Date(fromDate);
  const to = new Date(toDate);
  if (!(from < to)) return [];

  const unitAmount = Number(sub.unitAmountSubunits) || planInfo.unitAmount;
  const interval = planInfo.interval;

  const renewals = [];
  // La próxima fecha de cobro es el currentPeriodEnd.
  let next = new Date(sub.currentPeriodEnd);

  // Si el cliente dejó cancelAtPeriodEnd, NO renueva más allá de esa fecha.
  const horizon = sub.cancelAtPeriodEnd ? next : to;

  while (next >= from && next < to && next <= horizon) {
    renewals.push({ dateIso: next.toISOString(), amountSubunits: unitAmount });
    if (sub.cancelAtPeriodEnd) break; // solo la actual, no más
    next = interval === 'month' ? addMonthsUtc(next, 1) : addYearsUtc(next, 1);
  }
  return renewals;
};

// ---------------------------------------------------------------------
// Forecast para un consultor
// ---------------------------------------------------------------------

/**
 * Proyecta las comisiones del consultor (CX de su cartera + 5% CXL
 * sobre cadenas subordinadas) sobre un horizonte temporal.
 *
 * @param {Object}  params
 * @param {Date|string} params.fromDate
 * @param {Date|string} params.toDate
 * @param {Array<{sellerUserId, sellerDisplayName?, sub}>}
 *   params.portfolio - Sellers propios del consultor con su sub
 *   actual (shape de xololoSubscription metadata).
 * @param {Array<{consultantUserId, consultantDisplayName?,
 *   portfolio: Array}>} [params.cxlSubordinates] - Si el consultor es
 *   CXL, portfolios de los CX bajo su cadena (para calcular +5%).
 *
 * @returns {{
 *   months: Array<{ yearMonth, cxGrossSubunits, cxlOverrideGrossSubunits,
 *                   totalGrossSubunits, sellers: Array }>,
 *   totals: { months, cxGrossSubunits, cxlOverrideGrossSubunits,
 *             totalGrossSubunits }
 * }}
 */
const forecastCommissionsForConsultant = ({
  fromDate,
  toDate,
  portfolio = [],
  cxlSubordinates = [],
}) => {
  const buckets = new Map(); // yearMonth → { cxGross, cxlGross, sellers:[] }

  const bucketFor = ym => {
    if (!buckets.has(ym)) {
      buckets.set(ym, {
        yearMonth: ym,
        cxGrossSubunits: 0,
        cxlOverrideGrossSubunits: 0,
        sellers: [],
      });
    }
    return buckets.get(ym);
  };

  // --- 1) Portafolio propio → 20% al CX ---
  portfolio.forEach(entry => {
    const renewals = projectRenewals({ sub: entry.sub, fromDate, toDate });
    renewals.forEach(r => {
      const ym = yearMonthOf(r.dateIso);
      if (!ym) return;
      const commission = round(r.amountSubunits * SUBSCRIPTION_RATE);
      const b = bucketFor(ym);
      b.cxGrossSubunits += commission;
      b.sellers.push({
        sellerUserId: entry.sellerUserId,
        sellerDisplayName: entry.sellerDisplayName || null,
        plan: entry.sub?.plan || null,
        amountSubunits: r.amountSubunits,
        commissionSubunits: commission,
        concept: 'cx_subscription',
        dateIso: r.dateIso,
      });
    });
  });

  // --- 2) CXL override → 5% sobre cada renovación de los CX subordinados ---
  cxlSubordinates.forEach(cxSubord => {
    const subPortfolio = Array.isArray(cxSubord.portfolio) ? cxSubord.portfolio : [];
    subPortfolio.forEach(entry => {
      const renewals = projectRenewals({ sub: entry.sub, fromDate, toDate });
      renewals.forEach(r => {
        const ym = yearMonthOf(r.dateIso);
        if (!ym) return;
        const commission = round(r.amountSubunits * CXL_OVERRIDE_RATE);
        const b = bucketFor(ym);
        b.cxlOverrideGrossSubunits += commission;
        b.sellers.push({
          sellerUserId: entry.sellerUserId,
          sellerDisplayName: entry.sellerDisplayName || null,
          plan: entry.sub?.plan || null,
          amountSubunits: r.amountSubunits,
          commissionSubunits: commission,
          concept: 'cxl_override',
          viaConsultantUserId: cxSubord.consultantUserId,
          viaConsultantDisplayName: cxSubord.consultantDisplayName || null,
          dateIso: r.dateIso,
        });
      });
    });
  });

  // Serializa en orden cronológico.
  const months = [...buckets.values()]
    .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth))
    .map(m => ({
      ...m,
      totalGrossSubunits: m.cxGrossSubunits + m.cxlOverrideGrossSubunits,
    }));

  const totals = months.reduce(
    (acc, m) => {
      acc.cxGrossSubunits += m.cxGrossSubunits;
      acc.cxlOverrideGrossSubunits += m.cxlOverrideGrossSubunits;
      acc.totalGrossSubunits += m.totalGrossSubunits;
      return acc;
    },
    { months: months.length, cxGrossSubunits: 0, cxlOverrideGrossSubunits: 0, totalGrossSubunits: 0 }
  );

  return { months, totals };
};

// ---------------------------------------------------------------------
// Growth estimate (motivacional — "si logras N altas")
// ---------------------------------------------------------------------

/**
 * Estima la comisión adicional si el consultor cumple una meta de altas
 * nuevas por mes. Incluye:
 *   - Onboarding $499 × N (user confirmó #2 2026-12-17: onboarding no
 *     aplica a renovación pero SÍ a crecimiento).
 *   - Primera suscripción × N × 20% (una por cada seller alta).
 *
 * El consultor ve: "si logras 3 altas de Starter anual este mes, ganas
 * $X extra".
 *
 * @param {Object} params
 * @param {number} params.newSellersCount - Cuántos sellers nuevos.
 * @param {string} params.plan - 'annual' | 'monthly' |
 *   'enterprise_annual' | 'enterprise_monthly'.
 * @param {number} [params.onboardingFeeSubunits=49900] - $499 por default.
 */
const estimateGrowthCommission = ({
  newSellersCount,
  plan,
  onboardingFeeSubunits = 49900,
}) => {
  const n = Math.max(0, Math.floor(Number(newSellersCount) || 0));
  if (n === 0) return { newSellersCount: 0, onboardingGrossSubunits: 0, firstSubGrossSubunits: 0, totalGrossSubunits: 0 };
  const planInfo = PLAN_PRICES[plan];
  const subAmount = planInfo?.unitAmount || 0;

  const onboardingGross = n * onboardingFeeSubunits;
  const firstSubGross = round(n * subAmount * SUBSCRIPTION_RATE);
  return {
    newSellersCount: n,
    onboardingGrossSubunits: onboardingGross,
    firstSubGrossSubunits: firstSubGross,
    totalGrossSubunits: onboardingGross + firstSubGross,
  };
};

module.exports = {
  // API principal
  forecastCommissionsForConsultant,
  projectRenewals,
  estimateGrowthCommission,

  // Constantes (reusadas por UI para labels)
  SUBSCRIPTION_RATE,
  CXL_OVERRIDE_RATE,
  PLAN_PRICES,

  // Helpers expuestos para tests
  yearMonthOf,
};
