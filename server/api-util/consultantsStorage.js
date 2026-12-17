// XOLOLO 2026-12-10 — Xololo CRM PR 2 storage de consultores.
//
// Un consultor es un user Xololo (con su cuenta normal) al que OPS marca
// como "consultor" para asignarle leads/tickets del CRM. Vive en R2
// como registro standalone — no requiere tocar publicData del user en
// Sharetribe (lo cual necesitaría SDK admin y un flujo más pesado).
//
//   consultants/by-user/{userId}.json      ← record completo
//   consultants/active/{userId}.json       ← alias presente solo si
//                                             isActive=true; facilita
//                                             listar el pool activo para
//                                             el motor de asignación (PR 3)
//
// Shape de un consultor:
//   {
//     userId, email, displayName,
//     calendlyUrl: 'https://calendly.com/juan/llamada-xololo' | null,
//     specialties: {
//       states:      ['Querétaro', ...],
//       communities: ['opf', ...],
//       topics:      ['publicar_producto', ...],
//     },
//     isActive: true,
//     notes: null,
//     createdAt, updatedAt,
//     createdBy, updatedBy,          // operator email
//   }
//
// calendlyUrl: PR 5. Link personal del consultor (Calendly free basta).
// Si está presente, el motor de PR 5 lo adjunta al assignedTo del ticket
// y el ack email al prospecto incluye CTA "Agenda videollamada" cuando
// el prospecto marcó wantsConsultant en /contacto y el topic es
// seller-prospect.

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

const keyByUser = userId => `consultants/by-user/${userId}.json`;
const keyActive = userId => `consultants/active/${userId}.json`;
const keyActivePrefix = () => `consultants/active/`;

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

const normalizeCalendly = raw => {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return null;
  // Aceptamos solo URLs de calendly.com (free o pago). Rechazamos para
  // evitar pegar un link random.
  if (!/^https:\/\/calendly\.com\//i.test(v)) return null;
  // Normaliza quitando tracking params largos (opcional).
  return v.slice(0, 500);
};

// XOLOLO 2026-12-11 — PR 8: video promocional del consultor (YouTube /
// Loom / Vimeo). Se pre-llena en los outreach emails outbound. Validamos
// solo que sea http/https; el consultor pega su link.
const normalizeVideoUrl = raw => {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) return null;
  return v.slice(0, 500);
};

const upsertConsultant = async (next, { operatorEmail } = {}) => {
  const now = new Date().toISOString();
  const existing = next.userId ? await getObjectJson(keyByUser(next.userId)) : null;
  const calendlyUrl =
    next.calendlyUrl === undefined
      ? existing?.calendlyUrl || null
      : normalizeCalendly(next.calendlyUrl);
  const promoVideoUrl =
    next.promoVideoUrl === undefined
      ? existing?.promoVideoUrl || null
      : normalizeVideoUrl(next.promoVideoUrl);
  // XOLOLO 2026-12-17 — bug fix CRM autoasignación:
  // Antes el merge reseteaba specialties a {states:[], communities:[],
  // topics:[]} cuando `next.specialties` era undefined. Esto corrompía
  // al consultor cada vez que llamaba updateMe (que solo pasa calendly
  // o promoVideoUrl). Resultado: el consultor perdía sus estados y la
  // regla `chooseByState` dejaba de funcionar para él. Fix: si
  // next.specialties es undefined, conservar existing.specialties
  // intacto. Si viene definido, respetar sus arrays con fallback al
  // existente (permite PATCH parcial).
  const existingSp = existing?.specialties || {};
  const mergedSpecialties =
    next.specialties === undefined
      ? {
          states: Array.isArray(existingSp.states) ? existingSp.states : [],
          communities: Array.isArray(existingSp.communities) ? existingSp.communities : [],
          topics: Array.isArray(existingSp.topics) ? existingSp.topics : [],
        }
      : {
          states: Array.isArray(next.specialties?.states)
            ? next.specialties.states
            : Array.isArray(existingSp.states) ? existingSp.states : [],
          communities: Array.isArray(next.specialties?.communities)
            ? next.specialties.communities
            : Array.isArray(existingSp.communities) ? existingSp.communities : [],
          topics: Array.isArray(next.specialties?.topics)
            ? next.specialties.topics
            : Array.isArray(existingSp.topics) ? existingSp.topics : [],
        };
  const merged = {
    ...(existing || {}),
    ...next,
    calendlyUrl,
    promoVideoUrl,
    specialties: mergedSpecialties,
    isActive: typeof next.isActive === 'boolean' ? next.isActive : existing?.isActive ?? true,
    updatedAt: now,
    updatedBy: operatorEmail || existing?.updatedBy || null,
    createdAt: existing?.createdAt || now,
    createdBy: existing?.createdBy || operatorEmail || null,
  };
  await putObject(keyByUser(merged.userId), merged);
  if (merged.isActive) {
    await putObject(keyActive(merged.userId), merged);
  } else {
    try {
      await deleteObject(keyActive(merged.userId));
    } catch (_) {
      // no existía; ok
    }
  }
  return merged;
};

const getConsultant = async userId => getObjectJson(keyByUser(userId));

// XOLOLO 2026-12-11 — PR 8: resolver consultor por email del operator
// logueado. Usamos esto para determinar si el OPS user actual tiene
// perfil de consultor en Xololo CRM. Case-insensitive.
const findConsultantByEmail = async email => {
  if (!email) return null;
  const normalized = String(email).trim().toLowerCase();
  const list = await listConsultants({ onlyActive: false });
  return list.find(c => String(c.email || '').trim().toLowerCase() === normalized) || null;
};

const listConsultants = async ({ onlyActive = false } = {}) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  if (onlyActive) {
    const resp = await client.send(
      new ListObjectsV2Command({ Bucket: BUCKET(), Prefix: keyActivePrefix(), MaxKeys: 500 })
    );
    const keys = (resp.Contents || []).map(c => c.Key);
    const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
    return items.filter(Boolean);
  }
  // Recorre todos los by-user/ (típicamente pocos — <50 consultores
  // esperados a mediano plazo).
  const resp = await client.send(
    new ListObjectsV2Command({ Bucket: BUCKET(), Prefix: 'consultants/by-user/', MaxKeys: 500 })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return items.filter(Boolean);
};

const removeConsultant = async userId => {
  await Promise.all([
    deleteObject(keyByUser(userId)).catch(() => {}),
    deleteObject(keyActive(userId)).catch(() => {}),
  ]);
};

module.exports = {
  upsertConsultant,
  getConsultant,
  findConsultantByEmail,
  listConsultants,
  removeConsultant,
};
