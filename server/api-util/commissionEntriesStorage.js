// XOLOLO ADR-013 PR C — storage de líneas de comisión (pagables
// pendientes + historial pagado).
//
// Shape canónico de una entry (devuelto por el motor + enriquecido):
//   {
//     entryId,                 // determinístico (invoiceId|consultant|concept|basis)
//     consultantUserId,
//     consultantRole,          // 'CX' | 'CXL'
//     concept,                 // 'subscription' | 'onboarding' | 'cxl_override'
//     basis,                   // 'cx_full' | 'cx_split' | 'onboarding_full' | 'onboarding_split' | 'cxl_leader'
//
//     // Contexto del cobro Stripe
//     sellerUserId,
//     stripeInvoiceId,
//     stripeSubscriptionId?,
//     periodStart, periodEnd,  // del invoice.lines
//     invoicePaidAtIso,
//
//     // Importes del motor (subunits = centavos MXN)
//     grossSaleSubunits,       // lo cobrado al seller (base del 20%/5%)
//     grossCommissionSubunits,
//     baseSubunits,
//     ivaChargedSubunits,
//     retentionIsrSubunits,
//     retentionIvaSubunits,
//     netPayableSubunits,
//     modoPago,
//     autoInvoiceVia,          // 'gigstack' | null
//     tipoPersona,
//     refineLater,
//
//     status,                  // 'pending_payment' | 'paid' | 'voided'
//     createdAt,
//     paidAt?,                 // seteado al marcar paid en PR D
//     paymentRef?,             // referencia bancaria/CFDI al marcar paid
//   }
//
// Keys en R2:
//   commissions/entries/{entryId}.json              ← source of truth
//   commissions/by-consultant/{userId}/{entryId}.json ← lookup rápido
//   commissions/by-invoice/{invoiceId}/{entryId}.json ← dedupe + rebuild
//   commissions/by-status/{status}/{entryId}.json   ← ventana 15/30 (PR D)
//
// Idempotencia: el mismo `entryId` sobrescribe. Si el webhook llega dos
// veces con el mismo invoice y motor produce el mismo breakdown, no
// duplica.

const crypto = require('crypto');
const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} = require('@aws-sdk/client-s3');

let r2 = null;
const getR2 = () => {
  if (r2) return r2;
  const endpoint = process.env.R2_ENDPOINT;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  if (!endpoint || !accessKeyId || !secretAccessKey) return null;
  r2 = new S3Client({
    region: 'auto',
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
  return r2;
};
const BUCKET = () => process.env.R2_BUCKET || 'xololo-media';

const STATUSES = new Set(['pending_payment', 'paid', 'voided']);

const keyPrimary = entryId => `commissions/entries/${entryId}.json`;
const keyByConsultant = (userId, entryId) =>
  `commissions/by-consultant/${userId}/${entryId}.json`;
const keyByInvoice = (invoiceId, entryId) =>
  `commissions/by-invoice/${invoiceId}/${entryId}.json`;
const keyByStatus = (status, entryId) =>
  `commissions/by-status/${status}/${entryId}.json`;

const prefixByConsultant = userId => `commissions/by-consultant/${userId}/`;
const prefixByInvoice = invoiceId => `commissions/by-invoice/${invoiceId}/`;
const prefixByStatus = status => `commissions/by-status/${status}/`;

/**
 * Genera un entryId determinístico. El webhook puede dispararse 2
 * veces con el mismo invoice: el mismo hash → sobrescribe sin duplicar.
 */
const genEntryId = ({ stripeInvoiceId, consultantUserId, concept, basis }) => {
  const seed = `${stripeInvoiceId}|${consultantUserId}|${concept}|${basis}`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
};

const putObject = async (key, body) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  await client.send(
    new PutObjectCommand({
      Bucket: BUCKET(),
      Key: key,
      Body: JSON.stringify(body),
      ContentType: 'application/json',
    })
  );
};

const getObjectJson = async key => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  try {
    const resp = await client.send(new GetObjectCommand({ Bucket: BUCKET(), Key: key }));
    const str = await resp.Body.transformToString('utf-8');
    return JSON.parse(str);
  } catch (e) {
    if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
};

const deleteObject = async key => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  await client.send(new DeleteObjectCommand({ Bucket: BUCKET(), Key: key }));
};

/**
 * Persiste una entry en todos los índices. Idempotente por entryId.
 * Si existe, se actualiza (manteniendo createdAt original).
 */
const writeEntry = async entry => {
  if (!entry?.entryId) throw new Error('entryId_required');
  const existing = await getObjectJson(keyPrimary(entry.entryId));
  const now = new Date().toISOString();
  const merged = {
    ...existing,
    ...entry,
    createdAt: existing?.createdAt || entry.createdAt || now,
    updatedAt: now,
  };
  // Si el status cambió, movemos entre índices by-status.
  const prevStatus = existing?.status;
  if (prevStatus && prevStatus !== merged.status) {
    await deleteObject(keyByStatus(prevStatus, merged.entryId)).catch(() => {});
  }
  await Promise.all([
    putObject(keyPrimary(merged.entryId), merged),
    putObject(keyByConsultant(merged.consultantUserId, merged.entryId), merged),
    merged.stripeInvoiceId
      ? putObject(keyByInvoice(merged.stripeInvoiceId, merged.entryId), merged)
      : Promise.resolve(),
    putObject(keyByStatus(merged.status, merged.entryId), merged),
  ]);
  return merged;
};

/**
 * Crea o actualiza una entry construyendo entryId determinístico a
 * partir del contexto. Se usa desde el recorder del webhook.
 */
const upsertCommissionEntry = async partial => {
  const entryId =
    partial.entryId ||
    genEntryId({
      stripeInvoiceId: partial.stripeInvoiceId,
      consultantUserId: partial.consultantUserId,
      concept: partial.concept,
      basis: partial.basis,
    });
  return writeEntry({ ...partial, entryId });
};

const listByConsultant = async (userId, { limit = 500, status } = {}) => {
  const client = getR2();
  if (!client) return [];
  const items = [];
  let continuationToken;
  do {
    // eslint-disable-next-line no-await-in-loop
    const resp = await client.send(
      new ListObjectsV2Command({
        Bucket: BUCKET(),
        Prefix: prefixByConsultant(userId),
        MaxKeys: 1000,
        ContinuationToken: continuationToken,
      })
    );
    const keys = (resp.Contents || []).map(c => c.Key);
    // eslint-disable-next-line no-await-in-loop
    const rows = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
    for (const r of rows) {
      if (!r) continue;
      if (status && r.status !== status) continue;
      items.push(r);
      if (items.length >= limit) break;
    }
    continuationToken = resp.IsTruncated ? resp.NextContinuationToken : null;
  } while (continuationToken && items.length < limit);
  items.sort((a, b) =>
    String(b.invoicePaidAtIso || b.createdAt || '').localeCompare(
      String(a.invoicePaidAtIso || a.createdAt || '')
    )
  );
  return items;
};

const listByInvoice = async invoiceId => {
  const client = getR2();
  if (!client) return [];
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: prefixByInvoice(invoiceId),
      MaxKeys: 100,
    })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const rows = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return rows.filter(Boolean);
};

const listByStatus = async (status, { limit = 1000 } = {}) => {
  if (!STATUSES.has(status)) throw new Error('status_invalid');
  const client = getR2();
  if (!client) return [];
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: prefixByStatus(status),
      MaxKeys: limit,
    })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const rows = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return rows.filter(Boolean);
};

const getEntry = async entryId => getObjectJson(keyPrimary(entryId));

/**
 * Marca una entry como pagada (PR D). Mueve índices by-status.
 */
const markEntryPaid = async (entryId, { paidAt, paymentRef }) => {
  const existing = await getEntry(entryId);
  if (!existing) return null;
  return writeEntry({
    ...existing,
    status: 'paid',
    paidAt: paidAt || new Date().toISOString(),
    paymentRef: paymentRef || null,
  });
};

/**
 * Agrupa entries de un consultor por YYYY-MM (invoice paid). Útil para
 * poblar el `history` del dashboard de PR B.5.
 */
const aggregateHistoryByMonth = entries => {
  const buckets = new Map();
  for (const e of entries) {
    const when = e.invoicePaidAtIso || e.createdAt;
    if (!when) continue;
    const ym = when.slice(0, 7); // YYYY-MM
    if (!buckets.has(ym)) {
      buckets.set(ym, {
        yearMonth: ym,
        paidGrossSubunits: 0,
        pendingGrossSubunits: 0,
        netPaidSubunits: 0,
        entries: [],
      });
    }
    const b = buckets.get(ym);
    const gross = Number(e.grossCommissionSubunits) || 0;
    const net = Number(e.netPayableSubunits) || 0;
    if (e.status === 'paid') {
      b.paidGrossSubunits += gross;
      b.netPaidSubunits += net;
    } else if (e.status === 'pending_payment') {
      b.pendingGrossSubunits += gross;
    }
    b.entries.push({
      entryId: e.entryId,
      concept: e.concept,
      status: e.status,
      grossCommissionSubunits: gross,
      netPayableSubunits: net,
      sellerUserId: e.sellerUserId,
      stripeInvoiceId: e.stripeInvoiceId,
      invoicePaidAtIso: e.invoicePaidAtIso,
    });
  }
  const months = [...buckets.values()].sort((a, b) =>
    a.yearMonth.localeCompare(b.yearMonth)
  );
  const totals = months.reduce(
    (acc, m) => {
      acc.paidGrossSubunits += m.paidGrossSubunits;
      acc.pendingGrossSubunits += m.pendingGrossSubunits;
      acc.netPaidSubunits += m.netPaidSubunits;
      acc.entriesCount += m.entries.length;
      return acc;
    },
    { entriesCount: 0, paidGrossSubunits: 0, pendingGrossSubunits: 0, netPaidSubunits: 0 }
  );
  return { months, totals };
};

module.exports = {
  STATUSES,
  genEntryId,
  writeEntry,
  upsertCommissionEntry,
  listByConsultant,
  listByInvoice,
  listByStatus,
  getEntry,
  markEntryPaid,
  aggregateHistoryByMonth,
};
