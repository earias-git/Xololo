// XOLOLO 2026-12-23 — Factura del pedido para el Cliente (PR 3).
//
//   POST /api/order-invoice/:txId
//     Auth: Cliente o Negocio del pedido. Asegura el recibo de autofactura
//     (lo crea si el gancho/job no lo hicieron) y devuelve el estado.
//     200 → { cfdi: { status, receiptUrl, validUntil, invoices, needsCreditNote } }
//     401 unauthorized · 403 forbidden · 404 not_found
//     502 pac_error · 503 pac_not_configured

const { getSdk } = require('../api-util/sdk');
const { getIntegrationSdk } = require('../api-util/integrationSdk');
const { getPacClient, isPacConfigured, GigstackError } = require('../api-util/billing');
const { ensureReceiptForTransaction, toParticipantView } = require('../api-util/orderReceipts');

const UUID_RE = /^[0-9a-f-]{36}$/i;

module.exports = async (req, res) => {
  if (!isPacConfigured()) return res.status(503).json({ error: 'pac_not_configured' });
  const txId = String(req.params.txId || '');
  if (!UUID_RE.test(txId)) return res.status(404).json({ error: 'not_found' });

  let userId;
  let tx;
  try {
    const sdk = getSdk(req, res);
    userId = (await sdk.currentUser.show()).data.data.id.uuid;
    // El SDK del usuario solo devuelve pedidos donde participa.
    tx = (await sdk.transactions.show({ id: txId, include: ['customer', 'provider'] })).data.data;
  } catch (e) {
    const status = e?.status === 404 || e?.status === 403 ? 404 : 401;
    return res.status(status).json({ error: status === 404 ? 'not_found' : 'unauthorized' });
  }
  const participants = [
    tx.relationships?.customer?.data?.id?.uuid,
    tx.relationships?.provider?.data?.id?.uuid,
  ];
  if (!participants.includes(userId)) return res.status(403).json({ error: 'forbidden' });

  const isdk = getIntegrationSdk();
  if (!isdk) return res.status(500).json({ error: 'integration_api_missing' });
  try {
    const cfdi = await ensureReceiptForTransaction({ isdk, pac: getPacClient(), txId });
    return res.json({ cfdi: toParticipantView(cfdi) });
  } catch (e) {
    if (e instanceof GigstackError) {
      // eslint-disable-next-line no-console
      console.warn('[order-invoice] PAC', e.status, e.code, e.message);
      return res.status(502).json({ error: 'pac_error' });
    }
    // eslint-disable-next-line no-console
    console.error('[order-invoice]', e?.message);
    return res.status(500).json({ error: 'internal' });
  }
};
