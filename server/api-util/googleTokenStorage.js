// XOLOLO 2026-12-14 — Xololo CRM PR 15 — storage encriptado de tokens
// Google OAuth del consultor.
//
// Guardamos refresh_token + access_token (ambos encriptados AES-256-GCM
// con GOOGLE_TOKEN_ENCRYPTION_KEY) en R2 bajo:
//
//   google-oauth/consultor/{consultantUserId}.json
//
// Shape persistido:
//   {
//     accessTokenEncrypted, refreshTokenEncrypted,
//     expiresAt, email, connectedAt, updatedAt
//   }

const crypto = require('crypto');
const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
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

// ---------------------------------------------------------------------
// Encryption helpers
// ---------------------------------------------------------------------

const getKey = () => {
  const raw = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!raw) throw new Error('google_encryption_key_missing');
  // Si viene base64 de 32 bytes, úsalo directo. Si no, deriva por SHA-256.
  try {
    const buf = Buffer.from(raw, 'base64');
    if (buf.length === 32) return buf;
  } catch (_) {
    // fallthrough to hash
  }
  return crypto.createHash('sha256').update(raw).digest();
};

const encrypt = plaintext => {
  if (!plaintext) return null;
  const key = getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
};

const decrypt = ciphertext => {
  if (!ciphertext) return null;
  const key = getKey();
  const buf = Buffer.from(ciphertext, 'base64');
  const iv = buf.slice(0, 12);
  const tag = buf.slice(12, 28);
  const enc = buf.slice(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
};

// ---------------------------------------------------------------------
// R2 I/O
// ---------------------------------------------------------------------

const keyByConsultor = consultantUserId =>
  `google-oauth/consultor/${consultantUserId}.json`;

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

// ---------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------

const putTokens = async (consultantUserId, { accessToken, refreshToken, expiresAt, email }) => {
  const existing = await getObjectJson(keyByConsultor(consultantUserId));
  const record = {
    accessTokenEncrypted: encrypt(accessToken),
    refreshTokenEncrypted: refreshToken
      ? encrypt(refreshToken)
      : existing?.refreshTokenEncrypted || null,
    expiresAt,
    email: email || existing?.email || null,
    connectedAt: existing?.connectedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  await putObject(keyByConsultor(consultantUserId), record);
  return record;
};

const getTokens = async consultantUserId => {
  const raw = await getObjectJson(keyByConsultor(consultantUserId));
  if (!raw) return null;
  try {
    return {
      accessToken: raw.accessTokenEncrypted ? decrypt(raw.accessTokenEncrypted) : null,
      refreshToken: raw.refreshTokenEncrypted ? decrypt(raw.refreshTokenEncrypted) : null,
      expiresAt: raw.expiresAt,
      email: raw.email,
      connectedAt: raw.connectedAt,
      updatedAt: raw.updatedAt,
    };
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[googleTokenStorage.getTokens] decrypt failed', e?.message);
    return null;
  }
};

const isConnected = async consultantUserId => {
  const raw = await getObjectJson(keyByConsultor(consultantUserId));
  return !!(raw && raw.refreshTokenEncrypted);
};

const deleteTokens = async consultantUserId => {
  try {
    await deleteObject(keyByConsultor(consultantUserId));
  } catch (_) {
    // noop
  }
};

const getConnectionInfo = async consultantUserId => {
  const raw = await getObjectJson(keyByConsultor(consultantUserId));
  if (!raw) return { connected: false };
  return {
    connected: !!raw.refreshTokenEncrypted,
    email: raw.email || null,
    connectedAt: raw.connectedAt || null,
    updatedAt: raw.updatedAt || null,
  };
};

module.exports = {
  putTokens,
  getTokens,
  isConnected,
  deleteTokens,
  getConnectionInfo,
};
