// XOLOLO 2026-12-23 — Job de autofactura (PR 3 facturación).
//
// Lee los eventos `transaction/transitioned` de Sharetribe cada 5 min:
//   - confirm-payment → asegura el recibo (respaldo del gancho inmediato
//     en transition-privileged, por si el PAC no respondió en el momento).
//   - cancel / auto-cancel (+ desde disputa) → cierra el recibo si nadie
//     facturó, o marca la venta para nota de crédito si ya se timbró.
// El cursor vive en memoria; al arrancar re-lee las últimas 24 h y todo
// es idempotente. Solo corre si el PAC está configurado.

const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured } = require('../api-util/billing');
const {
  TRANSITION_PAID,
  CANCEL_TRANSITIONS,
  ensureReceiptForTransaction,
  handleTransactionCanceled,
} = require('../api-util/orderReceipts');
const { flagFeeCreditNoteOnCancel } = require('../api-util/xololoIssuer');

const RUN_EVERY_MS = 5 * 60 * 1000;
const LOOKBACK_MS = 24 * 60 * 60 * 1000;
const PAGE_SIZE = 100;

let cursor = null;

const processEvent = async ({ isdk, pac, event }) => {
  const resource = event.attributes?.resource;
  const txId = event.attributes?.resourceId?.uuid || resource?.id?.uuid;
  const lastTransition = resource?.attributes?.lastTransition;
  if (!txId || !lastTransition) return 'skipped';
  if (lastTransition === TRANSITION_PAID) {
    await ensureReceiptForTransaction({ isdk, pac, txId });
    return 'paid';
  }
  if (CANCEL_TRANSITIONS.has(lastTransition)) {
    await handleTransactionCanceled({ isdk, pac, txId });
    await flagFeeCreditNoteOnCancel({ isdk, txId });
    return 'canceled';
  }
  return 'skipped';
};

const runTick = async ({ isdk = getIntegrationSdk(), pac, now = Date.now() } = {}) => {
  if (!isdk) return { processed: 0, failed: 0, reason: 'no_integration_sdk' };
  const client = pac || getPacClient();
  let processed = 0;
  let failed = 0;
  for (;;) {
    const params = cursor
      ? { startAfterSequenceId: cursor }
      : { createdAtStart: new Date(now - LOOKBACK_MS) };
    const resp = await isdk.events.query({ ...params, eventTypes: 'transaction/transitioned' });
    const events = resp.data.data || [];
    for (const event of events) {
      try {
        const r = await processEvent({ isdk, pac: client, event });
        if (r !== 'skipped') processed += 1;
      } catch (e) {
        failed += 1;
        // eslint-disable-next-line no-console
        console.warn('[cfdi-receipts] evento falló', event.attributes?.sequenceId, e?.message);
      }
      cursor = event.attributes?.sequenceId ?? cursor;
    }
    if (events.length < PAGE_SIZE) break;
  }
  return { processed, failed };
};

let intervalHandle = null;

const start = () => {
  if (intervalHandle) return;
  if (!isPacConfigured()) {
    // eslint-disable-next-line no-console
    console.log('[cfdi-receipts] PAC no configurado, job apagado');
    return;
  }
  const tick = () =>
    runTick()
      .then(r => {
        // eslint-disable-next-line no-console
        if (r.processed || r.failed) console.log('[cfdi-receipts] tick:', r);
      })
      .catch(e => {
        // eslint-disable-next-line no-console
        console.warn('[cfdi-receipts] tick falló', e?.message);
      });
  setTimeout(tick, 60 * 1000);
  intervalHandle = setInterval(tick, RUN_EVERY_MS);
};

const stop = () => {
  if (intervalHandle) clearInterval(intervalHandle);
  intervalHandle = null;
};

module.exports = { start, stop, runTick, _resetCursorForTests: () => (cursor = null) };
