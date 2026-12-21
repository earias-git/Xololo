// XOLOLO ADR-013 PR E — Historial de transferencias de cartera
// (seller cambia de consultor).
//
// Shape de una transfer:
//   {
//     transferId,
//     sellerUserId,
//     sellerSnapshot: { displayName?, email? },
//     fromConsultantUserId: '...' | null,  // null si es primera asignación
//     fromConsultantSnapshot: { displayName, email, role } | null,
//     toConsultantUserId: '...' | null,    // null si se removió (unassign)
//     toConsultantSnapshot: { displayName, email, role } | null,
//     reason,              // enum LOCKED (ver REASONS)
//     subreason?,          // enum LOCKED (ver BAD_RATING_SUBREASONS para bad_rating)
//     note?,               // texto libre OPS (<= 800 chars)
//     by,                  // operator email
//     createdAt,
//   }
//
// Keys R2:
//   portfolio-transfers/by-id/{transferId}.json              ← source of truth
//   portfolio-transfers/by-seller/{sellerUserId}/{transferId}.json
//   portfolio-transfers/by-to/{toUserId}/{transferId}.json     ← recibió
//   portfolio-transfers/by-from/{fromUserId}/{transferId}.json ← cedió

const crypto = require('crypto');
const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  ListObjectsV2Command,
} = require('@aws-sdk/client-s3');

// ADR-013 §5 — razones de cambio LOCKED. Modificar requiere ADR update.
const REASONS = Object.freeze({
  SELLER_REQUEST: 'seller_request',             // Solicitud del seller
  SELLER_VOLUNTARY: 'seller_voluntary',         // Voluntad del seller (sin motivo específico)
  CONSULTANT_RESIGNED: 'consultant_resigned',   // Consultor salió de Xololo
  BAD_RATING: 'bad_rating',                     // Mala calificación (requiere subreason)
  SUPER_ADMIN_OVERRIDE: 'super_admin_override', // Determinación super admin
  INITIAL_ASSIGNMENT: 'initial_assignment',     // Primera asignación (no es cambio real)
  UNASSIGNMENT: 'unassignment',                 // Se quita el consultor (sin reasignar)
});

// Subrazones LOCKED para bad_rating (ADR-013 §5).
const BAD_RATING_SUBREASONS = Object.freeze({
  NO_REPLY_48H: 'no_reply_48h',           // Consultor no contestó mensajes >48h
  INCORRECT_INFO: 'incorrect_info',       // Info fiscal/legal incorrecta
  DISRESPECTFUL: 'disrespectful',         // Trato irrespetuoso
  MISSED_MEETING: 'missed_meeting',       // No asistió a cita agendada
  OFFERED_OFFPLATFORM: 'offered_offplatform', // Propuso cobrar fuera
  OTHER: 'other',                         // Otro (requiere note)
});

const VALID_REASONS = new Set(Object.values(REASONS));
const VALID_SUBREASONS = new Set(Object.values(BAD_RATING_SUBREASONS));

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

const keyPrimary = id => `portfolio-transfers/by-id/${id}.json`;
const keyBySeller = (sellerId, id) =>
  `portfolio-transfers/by-seller/${sellerId}/${id}.json`;
const keyByTo = (userId, id) => `portfolio-transfers/by-to/${userId}/${id}.json`;
const keyByFrom = (userId, id) => `portfolio-transfers/by-from/${userId}/${id}.json`;

const prefixBySeller = sellerId => `portfolio-transfers/by-seller/${sellerId}/`;
const prefixByTo = userId => `portfolio-transfers/by-to/${userId}/`;
const prefixByFrom = userId => `portfolio-transfers/by-from/${userId}/`;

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

/**
 * Normaliza y valida la razón de una transferencia. Devuelve
 * {reason, subreason} normalizados o lanza error estructurado.
 */
const normalizeReason = ({ reason, subreason, note }) => {
  const r = String(reason || '').trim().toLowerCase();
  if (!r) return { reason: null, subreason: null };
  if (!VALID_REASONS.has(r)) {
    const e = new Error('reason_invalid');
    e.http = 400;
    throw e;
  }
  let sr = null;
  if (r === REASONS.BAD_RATING) {
    sr = String(subreason || '').trim().toLowerCase();
    if (!sr || !VALID_SUBREASONS.has(sr)) {
      const e = new Error('subreason_invalid');
      e.http = 400;
      throw e;
    }
    if (sr === BAD_RATING_SUBREASONS.OTHER && !String(note || '').trim()) {
      const e = new Error('note_required_for_other_subreason');
      e.http = 400;
      throw e;
    }
  }
  return { reason: r, subreason: sr };
};

/**
 * Registra una transferencia en R2. Escribe en 4 índices.
 */
const recordTransfer = async opts => {
  const {
    sellerUserId,
    sellerSnapshot = null,
    fromConsultantUserId = null,
    fromConsultantSnapshot = null,
    toConsultantUserId = null,
    toConsultantSnapshot = null,
    reason,
    subreason,
    note,
    by,
  } = opts;
  if (!sellerUserId) throw new Error('sellerUserId_required');

  const { reason: normReason, subreason: normSub } = normalizeReason({
    reason,
    subreason,
    note,
  });

  const transferId = crypto.randomUUID();
  const now = new Date().toISOString();
  const row = {
    transferId,
    sellerUserId,
    sellerSnapshot,
    fromConsultantUserId,
    fromConsultantSnapshot,
    toConsultantUserId,
    toConsultantSnapshot,
    reason: normReason,
    subreason: normSub,
    note: note ? String(note).trim().slice(0, 800) : null,
    by: by || null,
    createdAt: now,
  };

  await Promise.all([
    putObject(keyPrimary(transferId), row),
    putObject(keyBySeller(sellerUserId, transferId), row),
    toConsultantUserId
      ? putObject(keyByTo(toConsultantUserId, transferId), row)
      : Promise.resolve(),
    fromConsultantUserId
      ? putObject(keyByFrom(fromConsultantUserId, transferId), row)
      : Promise.resolve(),
  ]);
  return row;
};

const listBySeller = async sellerUserId => {
  const client = getR2();
  if (!client) return [];
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: prefixBySeller(sellerUserId),
      MaxKeys: 200,
    })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const rows = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return rows
    .filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(a.createdAt));
};

/**
 * Lista todos los movimientos donde el consultor participó (como
 * entrante o saliente), con bandera `direction`.
 */
const listByConsultant = async consultantUserId => {
  const client = getR2();
  if (!client) return [];
  const [toResp, fromResp] = await Promise.all([
    client.send(
      new ListObjectsV2Command({
        Bucket: BUCKET(),
        Prefix: prefixByTo(consultantUserId),
        MaxKeys: 500,
      })
    ),
    client.send(
      new ListObjectsV2Command({
        Bucket: BUCKET(),
        Prefix: prefixByFrom(consultantUserId),
        MaxKeys: 500,
      })
    ),
  ]);
  const toKeys = (toResp.Contents || []).map(c => c.Key);
  const fromKeys = (fromResp.Contents || []).map(c => c.Key);
  const [toRows, fromRows] = await Promise.all([
    Promise.all(toKeys.map(k => getObjectJson(k).catch(() => null))),
    Promise.all(fromKeys.map(k => getObjectJson(k).catch(() => null))),
  ]);
  const seen = new Set();
  const out = [];
  for (const r of toRows) {
    if (!r) continue;
    seen.add(r.transferId);
    out.push({ ...r, direction: 'received' });
  }
  for (const r of fromRows) {
    if (!r) continue;
    // Si una transfer involucra al mismo consultor en ambos lados
    // (rarísimo), deja la primera ocurrencia 'received'.
    if (seen.has(r.transferId)) continue;
    seen.add(r.transferId);
    out.push({ ...r, direction: 'released' });
  }
  return out.sort((a, b) =>
    String(b.createdAt).localeCompare(a.createdAt)
  );
};

const getTransfer = async transferId => getObjectJson(keyPrimary(transferId));

module.exports = {
  REASONS,
  BAD_RATING_SUBREASONS,
  VALID_REASONS,
  VALID_SUBREASONS,
  normalizeReason,
  recordTransfer,
  listBySeller,
  listByConsultant,
  getTransfer,
};
