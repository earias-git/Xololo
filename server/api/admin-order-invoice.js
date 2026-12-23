// XOLOLO 2026-12-23 — Facturación de un pedido para OPS (PR 4).
//
//   GET  /api/admin/order-invoice/:txId
//     Estado completo de metadata.xololoCfdi del pedido (recibo, UUIDs,
//     nota de crédito).
//   POST /api/admin/order-invoice/:txId/credit-note
//     Reintenta la nota de crédito de un pedido reembolsado ya facturado
//     (el job la intenta una vez al detectar la cancelación).
//     200 → { result: { action, uuid?, error? }, cfdi }
//
// Gate: operador con permiso de contabilidad (ver apiRouter).

const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured } = require('../api-util/billing');
const { CFDI_KEY, issueCreditNoteForTransaction } = require('../api-util/orderReceipts');

const UUID_RE = /^[0-9a-f-]{36}$/i;

const readCfdi = async (isdk, txId) => {
  const resp = await isdk.transactions.show({ id: txId });
  return resp.data.data.attributes?.metadata?.[CFDI_KEY] || null;
};

const show = async (req, res) => {
  const txId = String(req.params.txId || '');
  if (!UUID_RE.test(txId)) return res.status(404).json({ error: 'not_found' });
  const isdk = getIntegrationSdk();
  if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });
  try {
    return res.json({ cfdi: await readCfdi(isdk, txId) });
  } catch (e) {
    return res.status(e?.status === 404 ? 404 : 500).json({ error: 'not_found' });
  }
};

const retryCreditNote = async (req, res) => {
  if (!isPacConfigured()) return res.status(503).json({ error: 'pac_not_configured' });
  const txId = String(req.params.txId || '');
  if (!UUID_RE.test(txId)) return res.status(404).json({ error: 'not_found' });
  const isdk = getIntegrationSdk();
  if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });
  try {
    const result = await issueCreditNoteForTransaction({ isdk, pac: getPacClient(), txId });
    // eslint-disable-next-line no-console
    console.log(
      '[admin-order-invoice] nota de crédito',
      txId,
      result.action,
      'por',
      req.operator?.email
    );
    return res.json({ result, cfdi: await readCfdi(isdk, txId) });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[admin-order-invoice]', txId, e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};

module.exports = { show, retryCreditNote };
