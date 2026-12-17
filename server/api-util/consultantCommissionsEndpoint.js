// XOLOLO ADR-013 PR B.5 — Orquestador (NO puro) del dashboard
// "Mis comisiones": carga cartera + metadata de suscripción + cadena
// CXL si aplica, y llama al motor forecast.
//
// Se usa desde 2 endpoints:
//   - GET /api/ops/consultor/me/commissions (consultor logueado)
//   - GET /api/admin/consultants/:userId/commissions (admin)

const { getIntegrationSdk } = require('./integrationSdk');
const {
  listConsultants,
  getConsultant,
} = require('./consultantsStorage');
const {
  listSellersByConsultant,
} = require('./sellerConsultantAssignment');
const {
  forecastCommissionsForConsultant,
  PLAN_PRICES,
  SUBSCRIPTION_RATE,
  CXL_OVERRIDE_RATE,
} = require('./consultantForecast');
// XOLOLO ADR-013 PR C — historial real de commissionEntries en R2.
const {
  listByConsultant: listCommissionEntriesByConsultant,
  aggregateHistoryByMonth,
} = require('./commissionEntriesStorage');

// Shape que necesita el motor:
//   { sellerUserId, sellerDisplayName, sub: { plan, status, currentPeriodEnd,
//     cancelAtPeriodEnd, unitAmountSubunits? } }
//
// Shape que necesita el motor para CXL:
//   { consultantUserId, consultantDisplayName, portfolio: [...arriba...] }

const safeShowUser = async (isdk, userId) => {
  try {
    const r = await isdk.users.show({ id: userId });
    return r.data.data;
  } catch (e) {
    return null;
  }
};

/**
 * Carga la cartera del consultor lista para el motor:
 *   - sellerUserId
 *   - sellerDisplayName (de currentUser.attributes.profile)
 *   - sub (metadata.xololoSubscription)
 *
 * Fuente: sellerConsultantAssignment (asignación explícita vigente).
 * NO incluye "converted-only" (los filtra el endpoint /me/portfolio
 * para esa vista; aquí priorizamos simplicidad y consistencia con
 * la nómina real — a futuro integrar).
 */
const loadPortfolioForMotor = async (consultantUserId, isdk) => {
  const rows = await listSellersByConsultant(consultantUserId);
  const out = [];
  await Promise.all(
    rows.map(async r => {
      if (!r?.sellerUserId) return;
      const u = await safeShowUser(isdk, r.sellerUserId);
      if (!u) return;
      const profile = u.attributes?.profile || {};
      const metadata = profile.metadata || {};
      const sub = metadata.xololoSubscription || null;
      // Sólo incluimos sellers con sub activa o en gracia.
      if (!sub || !['active', 'past_due', 'trialing'].includes(sub.status)) {
        return;
      }
      out.push({
        sellerUserId: r.sellerUserId,
        sellerDisplayName:
          profile.displayName ||
          r.sellerSnapshot?.displayName ||
          r.sellerUserId,
        sub: {
          plan: sub.plan || null,
          status: sub.status || null,
          currentPeriodEnd: sub.currentPeriodEnd || null,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd === true,
          // billingPlans.js tiene los montos canónicos; si por alguna
          // razón el seller tiene un precio custom (grandfather), lo
          // podríamos leer de aquí.
          unitAmountSubunits: null,
        },
      });
    })
  );
  return out;
};

/**
 * Devuelve los CX subordinados de un CXL con sus respectivas carteras
 * lista para el motor.
 *
 * Un consultor se considera subordinado si tiene `cxlUserId === leaderId`.
 */
const loadCxlSubordinates = async (leaderUserId, isdk) => {
  const all = await listConsultants({ onlyActive: true });
  const subords = all.filter(c => c.cxlUserId === leaderUserId);
  const result = await Promise.all(
    subords.map(async c => ({
      consultantUserId: c.userId,
      consultantDisplayName: c.displayName || c.email || c.userId,
      portfolio: await loadPortfolioForMotor(c.userId, isdk),
    }))
  );
  return result;
};

/**
 * Arma el payload final del endpoint:
 *   - meta: resumen del consultor + fechas del horizonte
 *   - forecast: output del motor
 *   - history: stub vacío (PR C llenará commissionEntries)
 *   - growthScenarios: 3 escenarios "si cierras N altas" por plan
 */
const buildCommissionsPayload = async consultantUserId => {
  const consultant = await getConsultant(consultantUserId);
  if (!consultant) {
    const e = new Error('consultant_not_found');
    e.http = 404;
    throw e;
  }
  const isdk = getIntegrationSdk();
  if (!isdk) {
    const e = new Error('integration_api_missing');
    e.http = 500;
    throw e;
  }

  const now = new Date();
  const fromDate = now.toISOString();
  const toDate = new Date(
    Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), now.getUTCDate())
  ).toISOString();

  const portfolio = await loadPortfolioForMotor(consultantUserId, isdk);
  const cxlSubordinates =
    consultant.role === 'CXL'
      ? await loadCxlSubordinates(consultantUserId, isdk)
      : [];

  const forecast = forecastCommissionsForConsultant({
    fromDate,
    toDate,
    portfolio,
    cxlSubordinates,
  });

  // Growth scenarios: 3 metas motivacionales por mes.
  // El UI puede ofrecer un slider interactivo, pero por default
  // mostramos "si cierras 1 / 3 / 5 altas este mes gana".
  const { estimateGrowthCommission } = require('./consultantForecast');
  const growthScenarios = [1, 3, 5].map(n => ({
    newSellersCount: n,
    scenarios: {
      starter_annual: estimateGrowthCommission({ newSellersCount: n, plan: 'annual' }),
      starter_monthly: estimateGrowthCommission({ newSellersCount: n, plan: 'monthly' }),
      enterprise_annual: estimateGrowthCommission({
        newSellersCount: n,
        plan: 'enterprise_annual',
      }),
      enterprise_monthly: estimateGrowthCommission({
        newSellersCount: n,
        plan: 'enterprise_monthly',
      }),
    },
  }));

  return {
    meta: {
      consultantUserId,
      consultantDisplayName:
        consultant.displayName || consultant.email || consultant.userId,
      role: consultant.role || 'CX',
      leaderScope: consultant.leaderScope || null,
      fromDate,
      toDate,
      monthsAhead: 12,
      // Asunciones mostradas en el UI para que no haya sorpresas.
      assumptions: {
        noChurn: true,
        onboardingExcluded: true, // solo visible en growth scenarios
        amountReported: 'bruto', // decisión #4 earias
        subscriptionRate: SUBSCRIPTION_RATE,
        cxlOverrideRate: CXL_OVERRIDE_RATE,
      },
      portfolioSize: portfolio.length,
      cxlSubordinatesCount: cxlSubordinates.length,
    },
    forecast,
    // PR C: historial real de commissionEntries (pagados + pendientes
    // registrados por el webhook invoice.paid).
    history: await loadHistoryForConsultant(consultantUserId),
    growthScenarios,
  };
};

/**
 * Lee commissionEntries del consultor en R2 y los agrupa por mes.
 * Silent-fail: si R2 no responde, devuelve shape vacío compatible con
 * la UI (el dashboard no debe romper el forecast por el historial).
 */
const loadHistoryForConsultant = async consultantUserId => {
  try {
    const entries = await listCommissionEntriesByConsultant(consultantUserId);
    return aggregateHistoryByMonth(entries);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[consultantCommissionsEndpoint.history]', e?.message);
    return {
      months: [],
      totals: {
        entriesCount: 0,
        paidGrossSubunits: 0,
        pendingGrossSubunits: 0,
        netPaidSubunits: 0,
      },
    };
  }
};

module.exports = {
  buildCommissionsPayload,
  // Expuesto para pruebas o reuso puntual.
  loadPortfolioForMotor,
  loadCxlSubordinates,
};
