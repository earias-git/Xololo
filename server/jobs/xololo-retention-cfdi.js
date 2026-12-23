// XOLOLO 2026-12-23 — CFDI de Retenciones mensual (ADR-011). El SAT lo
// pide a más tardar el día 5 del mes siguiente: corre una vez al día,
// días 1 a 5, desde las 06:00 hora de CDMX, con los depósitos de meses ya
// cerrados que aún no tienen CFDI (idempotente por pedido; lo que quedó
// bloqueado se reintenta al día siguiente). Sin retenciones hechas no
// emite nada. Solo arranca si el PAC está configurado.

const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured } = require('../api-util/billing');
const { runMonthlyRetentionCfdi } = require('../api-util/xololoRetentions');
const { notifyOpsRetentions } = require('../api-util/fiscalOpsAlert');

const CHECK_EVERY_MS = 60 * 60 * 1000;
const RUN_FROM_HOUR_MX = 6;
const LAST_DAY_TO_RUN = 5;

let lastRunDay = null;
let intervalHandle = null;

const mxParts = now => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Mexico_City',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(new Date(now));
  const get = t => parts.find(p => p.type === t)?.value;
  return {
    dayKey: `${get('year')}-${get('month')}-${get('day')}`,
    day: Number(get('day')),
    hour: Number(get('hour')) % 24,
  };
};

const shouldRun = now => {
  const { dayKey, day, hour } = mxParts(now);
  return day <= LAST_DAY_TO_RUN && hour >= RUN_FROM_HOUR_MX && lastRunDay !== dayKey;
};

const tick = async (now = new Date()) => {
  if (!shouldRun(now)) return null;
  const isdk = getIntegrationSdk();
  if (!isdk) return null;
  lastRunDay = mxParts(now).dayKey;
  const summary = await runMonthlyRetentionCfdi({
    isdk,
    pac: getPacClient(),
    now,
    notifyOps: notifyOpsRetentions,
  });
  // eslint-disable-next-line no-console
  console.log('[xololo-retention-cfdi]', {
    ...summary,
    blocked: summary.blocked.length,
    missingSnapshot: summary.missingSnapshot.length,
  });
  return summary;
};

const start = () => {
  if (intervalHandle) return;
  if (!isPacConfigured()) {
    // eslint-disable-next-line no-console
    console.log('[xololo-retention-cfdi] PAC no configurado, job apagado');
    return;
  }
  intervalHandle = setInterval(() => {
    tick().catch(e => {
      lastRunDay = null;
      // eslint-disable-next-line no-console
      console.warn('[xololo-retention-cfdi] corrida falló', e?.message);
    });
  }, CHECK_EVERY_MS);
};

const stop = () => {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = null;
};

module.exports = { start, stop, tick, shouldRun, _reset: () => (lastRunDay = null) };
