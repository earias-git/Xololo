// XOLOLO ADR-013 PR A — storage de documentos legales del consultor.
//
// Un documento legal es un PDF/imagen/escaneo que respalda el file del
// consultor (CSF SAT, contrato firmado con Xololo, acta constitutiva si
// PM, INE del operador, etc.).
//
// Estructura en R2:
//   consultants/files/{userId}/{fileId}.{ext}        ← blob original
//   consultants/files-meta/{userId}/{fileId}.json    ← metadata
//
// La metadata guarda:
//   {
//     fileId, userId, kind, filename, contentType, sizeBytes,
//     uploadedAt, uploadedBy, blobKey, notes?
//   }
//
// kind (clasificación OPS, LOCKED en ADR-013):
//   csf              — Constancia de Situación Fiscal del SAT
//   contrato         — Contrato Xololo firmado
//   acta             — Acta constitutiva (solo PM)
//   ine_operador     — INE del operador (si PM)
//   ine_consultor    — INE del consultor PF
//   comprobante_dom  — Comprobante de domicilio ≤3 meses
//   rfc              — Cédula del RFC
//   otro             — Otros documentos
//
// NO guardamos PII sensible como CURP en la metadata — solo apunta al
// blob. Los blobs son PRIVADOS, nunca public URL.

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

const FILE_KINDS = new Set([
  'csf',
  'contrato',
  'acta',
  'ine_operador',
  'ine_consultor',
  'comprobante_dom',
  'rfc',
  'otro',
]);

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MiB
const ALLOWED_CONTENT_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/webp',
]);

const extForContentType = ct => {
  switch (ct) {
    case 'application/pdf':
      return 'pdf';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/heic':
      return 'heic';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
};

const genFileId = () => crypto.randomUUID();

const blobKey = (userId, fileId, ext) =>
  `consultants/files/${userId}/${fileId}.${ext}`;
const metaKey = (userId, fileId) =>
  `consultants/files-meta/${userId}/${fileId}.json`;
const metaPrefix = userId => `consultants/files-meta/${userId}/`;

const putObject = async (key, body, contentType) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  await client.send(
    new PutObjectCommand({
      Bucket: BUCKET(),
      Key: key,
      Body: body,
      ContentType: contentType,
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

const getObjectStream = async key => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  return client.send(new GetObjectCommand({ Bucket: BUCKET(), Key: key }));
};

const deleteObject = async key => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  await client.send(new DeleteObjectCommand({ Bucket: BUCKET(), Key: key }));
};

/**
 * Sube un archivo del consultor.
 *
 * @param {Object} params
 * @param {string} params.userId - userId del consultor.
 * @param {string} params.kind - uno de FILE_KINDS.
 * @param {string} params.filename - nombre original (solo display).
 * @param {string} params.contentType - MIME.
 * @param {Buffer} params.buffer - contenido binario.
 * @param {string} params.uploadedBy - email del operador OPS.
 * @param {string} [params.notes] - nota opcional.
 */
const uploadConsultantFile = async ({
  userId,
  kind,
  filename,
  contentType,
  buffer,
  uploadedBy,
  notes,
}) => {
  if (!userId) throw Object.assign(new Error('userId_required'), { http: 400 });
  if (!FILE_KINDS.has(kind))
    throw Object.assign(new Error('kind_invalid'), { http: 400 });
  if (!ALLOWED_CONTENT_TYPES.has(contentType))
    throw Object.assign(new Error('content_type_invalid'), { http: 400 });
  if (!Buffer.isBuffer(buffer) || buffer.length === 0)
    throw Object.assign(new Error('empty_body'), { http: 400 });
  if (buffer.length > MAX_FILE_BYTES)
    throw Object.assign(new Error('file_too_large'), { http: 413 });

  const fileId = genFileId();
  const ext = extForContentType(contentType);
  const bKey = blobKey(userId, fileId, ext);
  const mKey = metaKey(userId, fileId);

  const safeName = String(filename || `${kind}.${ext}`).slice(0, 200);
  const meta = {
    fileId,
    userId,
    kind,
    filename: safeName,
    contentType,
    sizeBytes: buffer.length,
    uploadedAt: new Date().toISOString(),
    uploadedBy: uploadedBy || null,
    blobKey: bKey,
    notes: notes ? String(notes).trim().slice(0, 500) : null,
  };

  await putObject(bKey, buffer, contentType);
  await putObject(mKey, Buffer.from(JSON.stringify(meta)), 'application/json');
  return meta;
};

const listConsultantFiles = async userId => {
  if (!userId) return [];
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const resp = await client.send(
    new ListObjectsV2Command({ Bucket: BUCKET(), Prefix: metaPrefix(userId), MaxKeys: 200 })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return items.filter(Boolean).sort((a, b) =>
    String(b.uploadedAt || '').localeCompare(String(a.uploadedAt || ''))
  );
};

const getConsultantFileMeta = async (userId, fileId) =>
  getObjectJson(metaKey(userId, fileId));

/**
 * Elimina un archivo del consultor (blob + metadata). Idempotente.
 */
const deleteConsultantFile = async (userId, fileId) => {
  const meta = await getConsultantFileMeta(userId, fileId);
  if (!meta) return { deleted: false, notFound: true };
  await Promise.all([
    meta.blobKey ? deleteObject(meta.blobKey).catch(() => {}) : Promise.resolve(),
    deleteObject(metaKey(userId, fileId)).catch(() => {}),
  ]);
  return { deleted: true };
};

/**
 * Obtiene el stream S3 del blob para re-emitirlo al navegador en un
 * download OPS. El endpoint debe hacer piping del Body a res.
 */
const getConsultantFileBlob = async (userId, fileId) => {
  const meta = await getConsultantFileMeta(userId, fileId);
  if (!meta?.blobKey) return null;
  const resp = await getObjectStream(meta.blobKey);
  return { meta, body: resp.Body, contentType: meta.contentType };
};

module.exports = {
  FILE_KINDS,
  MAX_FILE_BYTES,
  ALLOWED_CONTENT_TYPES,
  uploadConsultantFile,
  listConsultantFiles,
  getConsultantFileMeta,
  deleteConsultantFile,
  getConsultantFileBlob,
};
