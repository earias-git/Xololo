// XOLOLO 2026-12-15 — Xololo CRM PR 16c — batch semanal de digest al consultor.
//
// Diseño (idéntico al monthly-report):
//   - setInterval cada 1h.
//   - Dispara el batch si:
//       · hoy es LUNES en CDMX (día semana 1),
//       · hora CDMX entre 8 y 9,
//       · no se corrió aún esta semana (ISO week string).
//   - Batch: para cada consultor activo, computa su portfolio con la
//     misma lógica que /api/ops/consultor/portfolio y, si tiene al
//     menos 1 oportunidad, manda digest por email.
//   - Gated por env CONSULTANT_WEEKLY_DIGEST_ENABLED=true.
//   - Fire-and-forget: Promise.allSettled por consultor.

const { listConsultants } = require('../api-util/consultantsStorage');
const {
  listSellersByConsultant,
} = require('../api-util/sellerConsultantAssignment');
const {
  listTicketsByConsultantUserId,
} = require('../api-util/contactStorage');
const {
  sendConsultantWeeklyDigest,
} = require('../api-util/opsConsultorEmail');

const RUN_EVERY_MS = 60 * 60 * 1000; // 1h
const CDMX_UTC_OFFSET_HOURS = -6;

let lastRunWeek = null;

const cdmxNow = () => new Date(Date.now() + CDMX_UTC_OFFSET_HOURS * 60 * 60 * 1000);

// ISO week "YYYY-Www" based on CDMX time. Minimal implementation:
const currentWeekCdmx = () => {
  const d = cdmxNow();
  // Thursday of this week determines ISO week number.
  const tempDate = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = tempDate.getUTCDay() || 7;
  tempDate.setUTCDate(tempDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tempDate.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tempDate - yearStart) / 86400000 + 1) / 7);
  return `${tempDate.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
};

const shouldRun = () => {
  const d = cdmxNow();
  const day = d.getUTCDay(); // 0..6; 1 = Monday
  const hour = d.getUTCHours();
  if (day !== 1) return false;
  if (hour < 8 || hour >= 9) return false;
  const week = currentWeekCdmx();
  if (lastRunWeek === week) return false;
  return true;
};

// --- Clasificación (mismo algoritmo que ops-consultor.classifyRenewal)
const MS_DAY = 24 * 60 * 60 * 1000;

const classifyRenewal = ({ snapshot, lastTicketAt }) => {
  const sub = snapshot?.subscription || null;
  const status = sub?.status || null;
  const end = sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : null;
  const now = Date.now();
  let band = 'healthy';
  let daysToRenewal = null;
  if (status === 'past_due') band = 'past_due';
  else if (end != null) {
    daysToRenewal = Math.round((end - now) / MS_DAY);
    if (daysToRenewal < 0 && (status === 'canceled' || status === 'incomplete'))
      band = 'expired';
    else if (daysToRenewal < 0) band = 'past_due';
    else if (daysToRenewal <= 14) band = 'due_soon';
    else if (daysToRenewal <= 30) band = 'upcoming';
  }
  const daysSinceLastTicket = lastTicketAt
    ? Math.round((now - new Date(lastTicketAt).getTime()) / MS_DAY)
    : null;
  const tags = [];
  const activeSub = status === 'active' || status === 'trialing' || status === 'past_due';
  if (snapshot?.sellerMode === 'casual_reseller') tags.push('casual_to_plan');
  if (activeSub && sub?.plan === 'monthly') tags.push('monthly_to_annual');
  if (activeSub && sub?.tier === 'starter') tags.push('starter_to_enterprise');
  const hasUpsellTag = tags.length > 0;
  const isOpportunity =
    (band !== 'healthy' || hasUpsellTag) &&
    (daysSinceLastTicket == null || daysSinceLastTicket > 30);
  return { band, daysToRenewal, daysSinceLastTicket, opportunityTags: tags, isOpportunity };
};

const buildPortfolioForConsultant = async consultantUserId => {
  const [explicit, tickets] = await Promise.all([
    listSellersByConsultant(consultantUserId),
    listTicketsByConsultantUserId(consultantUserId),
  ]);
  const bySeller = new Map();
  for (const row of explicit) {
    if (!row?.sellerUserId) continue;
    bySeller.set(row.sellerUserId, {
      sellerUserId: row.sellerUserId,
      source: ['explicit'],
      assignedAt: row.assignedAt || null,
      snapshot: row.sellerSnapshot || null,
      lastTicketAt: null,
    });
  }
  for (const t of tickets) {
    const sid = t.convertedToSellerId || t.requester?.userId;
    if (!sid) continue;
    const prev = bySeller.get(sid);
    const ticketAt = t.createdAt || null;
    if (prev) {
      if (ticketAt && (!prev.lastTicketAt || new Date(ticketAt) > new Date(prev.lastTicketAt))) {
        prev.lastTicketAt = ticketAt;
      }
      if (t.convertedToSellerId && !prev.source.includes('converted'))
        prev.source.push('converted');
    } else if (t.convertedToSellerId) {
      bySeller.set(sid, {
        sellerUserId: sid,
        source: ['converted'],
        assignedAt: t.convertedAt || t.createdAt || null,
        snapshot: t.linkedSeller || null,
        lastTicketAt: ticketAt,
      });
    }
  }
  const items = Array.from(bySeller.values()).map(row => ({
    ...row,
    renewal: classifyRenewal(row),
  }));
  return items;
};

const runBatch = async ({ verbose = false } = {}) => {
  const consultants = await listConsultants({ onlyActive: true });
  if (!consultants.length) return { sent: 0, skipped: 0, total: 0, details: [] };
  const results = await Promise.allSettled(
    consultants.map(async c => {
      if (!c?.email) {
        return { consultantEmail: c?.email || null, skipped: 'no_email' };
      }
      const portfolio = await buildPortfolioForConsultant(c.userId);
      const opportunities = portfolio.filter(r => r.renewal?.isOpportunity);
      if (!opportunities.length) {
        return {
          consultantEmail: c.email,
          consultantUserId: c.userId,
          skipped: 'no_opportunities',
          portfolioTotal: portfolio.length,
        };
      }
      const emailResult = await sendConsultantWeeklyDigest({
        consultant: c,
        opportunities,
        portfolioTotal: portfolio.length,
      });
      return {
        consultantEmail: c.email,
        consultantUserId: c.userId,
        sent: !!emailResult?.ok,
        opportunitiesCount: opportunities.length,
        portfolioTotal: portfolio.length,
        emailMode: emailResult?.mode || null,
      };
    })
  );
  const details = results.map(r =>
    r.status === 'fulfilled' ? r.value : { error: r.reason?.message || 'unknown' }
  );
  const sent = details.filter(d => d?.sent === true).length;
  const skipped = details.length - sent;
  return {
    sent,
    skipped,
    total: consultants.length,
    ...(verbose ? { details } : {}),
  };
};

const tick = async () => {
  if (process.env.CONSULTANT_WEEKLY_DIGEST_ENABLED !== 'true') return;
  if (!shouldRun()) return;
  lastRunWeek = currentWeekCdmx();
  try {
    // eslint-disable-next-line no-console
    console.log(`[consultant-weekly-digest] starting batch for week ${lastRunWeek}`);
    const result = await runBatch();
    // eslint-disable-next-line no-console
    console.log(`[consultant-weekly-digest] done`, result);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[consultant-weekly-digest] batch failed:', e?.message);
  }
};

const start = () => {
  // Primer tick a los 60s de que arranque el server, luego cada hora.
  setTimeout(tick, 60 * 1000);
  setInterval(tick, RUN_EVERY_MS);
};

module.exports = { start, runBatch, buildPortfolioForConsultant, classifyRenewal };
