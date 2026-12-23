// XOLOLO 2026-12-23 — CFDI mensual de cargos por venta de Xololo a cada
// Negocio (PR 5). Revisa cada hora; corre el último día del mes a partir
// de las 21:00 hora de CDMX, antes de la global automática de Gigstack
// (23:00), para que los recibos de Negocios sin Constancia entren a la
// global del mismo mes. Idempotente: cada pedido facturado queda marcado.
// Solo arranca si el PAC está configurado.

const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured } = require('../api-util/billing');
const { runMonthlyFeeInvoicing, isLastDayOfMonthMx, mxMonth } = require('../api-util/xololoIssuer');

const CHECK_EVERY_MS = 60 * 60 * 1000;
const RUN_FROM_HOUR_MX = 21;

let lastRunMonth = null;
let intervalHandle = null;

const mxHour = now =>
  Number(
    new Date(now).toLocaleString('en-US', {
      timeZone: 'America/Mexico_City',
      hour: '2-digit',
      hour12: false,
    })
  );

const shouldRun = now =>
  isLastDayOfMonthMx(now) && mxHour(now) >= RUN_FROM_HOUR_MX && lastRunMonth !== mxMonth(now);

const tick = async (now = new Date()) => {
  if (!shouldRun(now)) return null;
  const isdk = getIntegrationSdk();
  if (!isdk) return null;
  lastRunMonth = mxMonth(now);
  const summary = await runMonthlyFeeInvoicing({ isdk, pac: getPacClient(), now });
  // eslint-disable-next-line no-console
  console.log('[xololo-fee-invoices]', summary);
  return summary;
};

const start = () => {
  if (intervalHandle) return;
  if (!isPacConfigured()) {
    // eslint-disable-next-line no-console
    console.log('[xololo-fee-invoices] PAC no configurado, job apagado');
    return;
  }
  intervalHandle = setInterval(() => {
    tick().catch(e => {
      lastRunMonth = null;
      // eslint-disable-next-line no-console
      console.warn('[xololo-fee-invoices] corrida falló', e?.message);
    });
  }, CHECK_EVERY_MS);
};

const stop = () => {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = null;
};

module.exports = { start, stop, tick, shouldRun, _reset: () => (lastRunMonth = null) };
