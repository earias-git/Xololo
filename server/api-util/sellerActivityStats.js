// XOLOLO 2026-12-11 — Xololo CRM PR 13 — métricas de actividad del seller.
//
// Dado un sellerUserId, devuelve:
//   { activeListings, ordersTotal, ordersMTD, gmvLifetimeCents,
//     gmvMTDCents, lastSaleAt }
//
// Fuente: Sharetribe Integration SDK (admin credentials, bypass tenant
// scope). Cache in-memory 5 min por seller — datos cambian poco pero el
// consultor refresca cada vez que abre el dashboard.
//
// Sin Integration SDK (no R2, no API keys): devuelve shape vacío sin
// romper flujo del dashboard.

const { getIntegrationSdk } = require('./integrationSdk');
const { readLineItemQty } = require('./lineItemMoney');

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 500;
const cache = new Map();

const getCached = key => {
  const e = cache.get(key);
  if (!e) return null;
  if (Date.now() - e.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, e);
  return e.value;
};

const setCached = (key, value) => {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
};

const emptyStats = () => ({
  activeListings: 0,
  ordersTotal: 0,
  ordersMTD: 0,
  gmvLifetimeCents: 0,
  gmvMTDCents: 0,
  lastSaleAt: null,
});

const countActiveListings = async (isdk, sellerId) => {
  let count = 0;
  for (let page = 1; page <= 10; page++) {
    const resp = await isdk.listings.query({
      authorId: sellerId,
      states: 'published',
      page,
      perPage: 100,
      'fields.listing': ['state'],
    });
    const data = resp.data.data || [];
    count += data.length;
    const totalPages = resp.data.meta?.totalPages || 1;
    if (page >= totalPages) break;
  }
  return count;
};

const computeTxStats = async (isdk, sellerId) => {
  const stats = emptyStats();
  const monthStart = new Date();
  monthStart.setHours(0, 0, 0, 0);
  monthStart.setDate(1);
  const monthStartMs = monthStart.getTime();

  for (let page = 1; page <= 20; page++) {
    const resp = await isdk.transactions.query({
      providerId: sellerId,
      page,
      perPage: 100,
      'fields.transaction': ['state', 'lineItems', 'lastTransitionedAt', 'createdAt'],
    });
    const data = resp.data.data || [];
    for (const tx of data) {
      const s = tx.attributes?.state;
      if (s === 'canceled' || s === 'refunded') continue;
      if (s === 'inquired' || s === 'pending-payment' || s === 'pending') continue;

      const txDate =
        tx.attributes?.lastTransitionedAt ||
        tx.attributes?.createdAt ||
        null;
      const txMs = txDate ? new Date(txDate).getTime() : 0;

      let txRevenueCents = 0;
      let txQty = 0;
      for (const li of tx.attributes?.lineItems || []) {
        if (li.code !== 'line-item/item') continue;
        const inc = li.includeFor || [];
        if (!inc.includes('customer') || !inc.includes('provider')) continue;
        txQty += readLineItemQty(li);
        const amt = Number(li.lineTotal?.amount);
        if (Number.isFinite(amt)) txRevenueCents += amt;
      }
      if (txQty === 0) continue;

      stats.ordersTotal += 1;
      stats.gmvLifetimeCents += txRevenueCents;
      if (txMs >= monthStartMs) {
        stats.ordersMTD += 1;
        stats.gmvMTDCents += txRevenueCents;
      }
      if (!stats.lastSaleAt || txMs > new Date(stats.lastSaleAt).getTime()) {
        stats.lastSaleAt = txDate;
      }
    }
    const totalPages = resp.data.meta?.totalPages || 1;
    if (page >= totalPages) break;
  }
  return stats;
};

const getSellerActivity = async sellerId => {
  if (!sellerId) return emptyStats();
  const cached = getCached(sellerId);
  if (cached) return cached;
  const isdk = getIntegrationSdk();
  if (!isdk) return emptyStats();

  try {
    const [listingsCount, txStats] = await Promise.all([
      countActiveListings(isdk, sellerId).catch(() => 0),
      computeTxStats(isdk, sellerId).catch(() => emptyStats()),
    ]);
    const result = { ...txStats, activeListings: listingsCount };
    setCached(sellerId, result);
    return result;
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[sellerActivityStats]', sellerId, e?.message);
    return emptyStats();
  }
};

module.exports = {
  getSellerActivity,
  emptyStats,
};
