// XOLOLO ADR-013 PR C — Orquestador llamado desde el webhook Stripe
// `invoice.paid`. Convierte una invoice ya cobrada en N líneas de
// comisión pending_payment que el ciclo quincenal (PR D) pagará.
//
// Flujo:
//   1. Identifica al seller del invoice.subscription.
//   2. Resuelve el CX asignado (sellerConsultantAssignment) y su CXL
//      (si cxlUserId).
//   3. Para cada line item relevante:
//      - subscription recurring  → motor saleType='subscription' + CX
//        (+ CXL si aplica).
//      - onboarding one-off      → motor saleType='onboarding' solo al CX
//        (CXL NO participa — ADR-013 §5).
//   4. Enriquece las entries con contexto Stripe e invoice-wide, y las
//      escribe en commissionEntriesStorage con status='pending_payment'.
//
// Idempotencia: el entryId es determinístico por (invoiceId, consultant,
// concept, basis). Si Stripe re-dispara el webhook, sobrescribe pero
// no duplica.
//
// El llamador (webhook) hace try/catch alrededor y nunca falla el 200
// para no entrar en retry loop infinito.

const {
  computeCommissionsForSale,
  DEFAULT_ONBOARDING_AMOUNT_SUBUNITS,
} = require('./consultantCommissions');
const { upsertCommissionEntry } = require('./commissionEntriesStorage');
const { getAssignedConsultant } = require('./sellerConsultantAssignment');
const { getConsultant } = require('./consultantsStorage');

// Line item classification: la línea de onboarding usa el lookup_key
// 'xololo-onboarding-fee' (ver billingPlans.js). El resto son suscripción
// recurrente del plan (annual/monthly/enterprise_*).
const ONBOARDING_LOOKUP = 'xololo-onboarding-fee';

const safeNumber = n => (Number.isFinite(Number(n)) ? Number(n) : 0);

const extractLookupKey = line => {
  // En invoices expandidas, line.price.lookup_key vive directo. En otras
  // formas puede estar en line.plan.id o line.pricing. Preferimos
  // lookup_key; si no, caemos a price.id.
  return (
    line?.price?.lookup_key ||
    line?.pricing?.lookup_key ||
    line?.price?.id ||
    line?.plan?.id ||
    null
  );
};

const isOnboardingLine = line => extractLookupKey(line) === ONBOARDING_LOOKUP;

/**
 * Toma el shape del seller consultor + CXL y lo reduce al shape mínimo
 * que espera el motor PR B.
 */
const toMotorConsultant = c =>
  c
    ? {
        userId: c.userId,
        modoPago: c.modoPago || 'factura',
        tipoPersona: c.tipoPersona || null,
        role: c.role || 'CX',
      }
    : null;

/**
 * Procesa UNA invoice.paid. Devuelve resumen para logs:
 *   { recorded: number, skipped: string[]|'reason', entries: [...] }
 */
const recordCommissionsForInvoice = async ({ invoice, sellerUserId }) => {
  const result = { recorded: 0, skipped: null, entries: [] };

  if (!invoice?.id) return { ...result, skipped: 'no_invoice_id' };
  if (!sellerUserId) return { ...result, skipped: 'no_seller' };

  const stripeInvoiceId = invoice.id;
  const stripeSubscriptionId = invoice.subscription || null;
  const invoicePaidAtIso = invoice.status_transitions?.paid_at
    ? new Date(invoice.status_transitions.paid_at * 1000).toISOString()
    : invoice.created
    ? new Date(invoice.created * 1000).toISOString()
    : new Date().toISOString();

  // 1) Consultor asignado.
  const assigned = await getAssignedConsultant(sellerUserId).catch(() => null);
  if (!assigned?.userId) {
    return { ...result, skipped: 'no_consultant_assigned' };
  }
  const cx = await getConsultant(assigned.userId);
  if (!cx) return { ...result, skipped: 'consultant_record_missing' };
  if (cx.isActive === false || cx.status === 'resigned' || cx.status === 'inactive') {
    // NO regeneramos comisiones para un CX inactivo. OPS puede
    // reasignar el seller y las próximas invoices sí registrarán.
    return { ...result, skipped: 'consultant_inactive' };
  }

  // 2) CXL arriba (si cxlUserId).
  let cxl = null;
  if (cx.cxlUserId) {
    const leader = await getConsultant(cx.cxlUserId);
    if (leader && leader.isActive !== false && leader.status !== 'resigned') {
      cxl = leader;
    }
  }

  // 3) Iterar line items de la invoice.
  const lines = invoice.lines?.data || [];
  const allEntries = [];

  for (const line of lines) {
    const amount = safeNumber(line.amount); // Stripe lo da en centavos
    if (amount <= 0) continue;

    // Periodo del line (útil para auditoría).
    const periodStart = line.period?.start
      ? new Date(line.period.start * 1000).toISOString()
      : null;
    const periodEnd = line.period?.end
      ? new Date(line.period.end * 1000).toISOString()
      : null;

    const isOnboarding = isOnboardingLine(line);

    let motorOutput;
    try {
      motorOutput = computeCommissionsForSale({
        saleType: isOnboarding ? 'onboarding' : 'subscription',
        grossSaleSubunits: isOnboarding ? 0 : amount, // onboarding usa el fijo del motor
        cx: toMotorConsultant(cx),
        cxl: isOnboarding ? null : toMotorConsultant(cxl), // CXL no toca onboarding
        onboardingAmountSubunits: isOnboarding
          ? amount || DEFAULT_ONBOARDING_AMOUNT_SUBUNITS
          : undefined,
      });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[commissionsRecorder] motor falló en line:', line.id, e?.message);
      continue;
    }

    for (const entry of motorOutput.entries) {
      allEntries.push({
        ...entry,
        sellerUserId,
        stripeInvoiceId,
        stripeSubscriptionId,
        periodStart,
        periodEnd,
        invoicePaidAtIso,
        grossSaleSubunits: amount,
        status: 'pending_payment',
      });
    }
  }

  // 4) Persistir con dedupe por entryId determinístico.
  for (const partial of allEntries) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const saved = await upsertCommissionEntry(partial);
      result.entries.push({
        entryId: saved.entryId,
        concept: saved.concept,
        consultantUserId: saved.consultantUserId,
        grossCommissionSubunits: saved.grossCommissionSubunits,
      });
      result.recorded += 1;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[commissionsRecorder] upsert falló:', e?.message);
    }
  }

  return result;
};

module.exports = {
  recordCommissionsForInvoice,
  isOnboardingLine,
};
