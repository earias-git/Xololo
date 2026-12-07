// XOLOLO 2026-12-07 — Feature "Enviar Presupuesto" PR 1 backbone.
//
// Storage R2 para los presupuestos. 3 índices:
//
//   quotes/by-id/{id}.json              ← fuente de verdad
//   quotes/by-token/{token}.json        ← alias para resolución pública
//                                         rápida; contiene { id }.
//   quotes/by-seller/{sellerId}/
//     {createdAtDesc}-{id}.json         ← índice para listado del seller;
//                                         createdAtDesc = 9999999999 - unix
//                                         sec, padded a 10 chars, para que
//                                         un list prefix devuelva orden
//                                         descendente natural.
//
// Las 3 copias contienen el JSON completo. Al actualizar status/viewed/
// accepted, re-escribimos las 3 para mantener consistencia. R2 es
// eventualmente consistente por key — para quotes no hay tráfico de
// lectura concurrente (un seller edita su propia quote; un buyer abre
// un link). Con eso basta.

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

const keyById = id => `quotes/by-id/${id}.json`;
const keyByToken = token => `quotes/by-token/${token}.json`;
const keyBySellerPrefix = sellerId => `quotes/by-seller/${sellerId}/`;
const keyBySeller = (sellerId, createdAt, id) => {
  // createdAtDesc = (99999999999 - unix sec) para que un list prefix
  // ordenado ascendente devuelva los más recientes primero.
  const secs = Math.floor(new Date(createdAt).getTime() / 1000);
  const desc = String(99999999999 - secs).padStart(11, '0');
  return `${keyBySellerPrefix(sellerId)}${desc}-${id}.json`;
};

const putObject = async (key, bodyJson) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  await client.send(
    new PutObjectCommand({
      Bucket: BUCKET(),
      Key: key,
      Body: JSON.stringify(bodyJson),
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

// ----------------------------------------------------------------------
// API pública del módulo
// ----------------------------------------------------------------------

/**
 * Persiste una quote nueva. Escribe las 3 copias en paralelo.
 */
const createQuote = async quote => {
  await Promise.all([
    putObject(keyById(quote.id), quote),
    putObject(keyByToken(quote.token), { id: quote.id }),
    putObject(keyBySeller(quote.sellerId, quote.createdAt, quote.id), quote),
  ]);
  return quote;
};

/**
 * Lee una quote por id. No valida ownership — el handler lo hace.
 */
const getQuoteById = async id => {
  return getObjectJson(keyById(id));
};

/**
 * Lee una quote por token público. Resuelve alias → id → objeto.
 */
const getQuoteByToken = async token => {
  const alias = await getObjectJson(keyByToken(token));
  if (!alias?.id) return null;
  return getQuoteById(alias.id);
};

/**
 * Re-persiste una quote (misma id/token/sellerId). Actualiza las 3
 * copias. Útil para transiciones de status y setters de viewedAt /
 * acceptedAt / revokedAt.
 */
const updateQuote = async quote => {
  await Promise.all([
    putObject(keyById(quote.id), quote),
    putObject(keyBySeller(quote.sellerId, quote.createdAt, quote.id), quote),
  ]);
  return quote;
};

/**
 * Lista las quotes de un seller en orden DESC por createdAt.
 * Retorna { items, nextContinuationToken }.
 */
const listQuotesBySeller = async (sellerId, { limit = 50, continuationToken } = {}) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: keyBySellerPrefix(sellerId),
      MaxKeys: Math.min(Math.max(1, limit), 200),
      ContinuationToken: continuationToken || undefined,
    })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return {
    items: items.filter(Boolean),
    nextContinuationToken: resp.NextContinuationToken || null,
  };
};

/**
 * Hard-delete de una quote (para testing/limpieza). Borra las 3 copias.
 */
const deleteQuote = async quote => {
  await Promise.all([
    deleteObject(keyById(quote.id)),
    deleteObject(keyByToken(quote.token)),
    deleteObject(keyBySeller(quote.sellerId, quote.createdAt, quote.id)),
  ]);
};

module.exports = {
  createQuote,
  getQuoteById,
  getQuoteByToken,
  updateQuote,
  listQuotesBySeller,
  deleteQuote,
  // expuestos para tests
  _internal: { keyById, keyByToken, keyBySeller },
};
