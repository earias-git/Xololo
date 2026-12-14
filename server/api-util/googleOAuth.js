// XOLOLO 2026-12-14 — Xololo CRM PR 15 — OAuth 2.0 con Google.
//
// Flow:
//   1. /api/ops/consultor/google/authorize → redirige a Google con state.
//   2. Usuario acepta → Google redirige a /callback con ?code=&state=.
//   3. /callback → intercambia code por access_token + refresh_token,
//      guarda encriptado en R2, redirige a /ops/consultor.
//
// Scopes requeridos:
//   · calendar.events — crear/modificar eventos propios + Meet links
//   · openid + email — para identificar al Google account conectado

const crypto = require('crypto');

const ROOT_URL = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'openid',
  'email',
];

const getRedirectUri = () =>
  process.env.GOOGLE_OAUTH_REDIRECT_URI ||
  `${ROOT_URL}/api/ops/consultor/google/callback`;

// state = base64(consultantUserId.timestamp.hmac). El HMAC asegura que
// nadie pueda inventarse un state que active el flujo con otro userId.
// TTL de 10 minutos.
const STATE_TTL_MS = 10 * 60 * 1000;

const signState = consultantUserId => {
  const secret =
    process.env.XOLOLO_ADMIN_JWT_SECRET ||
    process.env.JWT_SECRET ||
    process.env.OPERATOR_JWT_SECRET;
  if (!secret) throw new Error('jwt_secret_missing');
  const payload = `${consultantUserId}.${Date.now()}`;
  const hmac = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return Buffer.from(`${payload}.${hmac}`).toString('base64url');
};

const verifyState = state => {
  if (!state) return null;
  try {
    const secret =
      process.env.XOLOLO_ADMIN_JWT_SECRET ||
      process.env.JWT_SECRET ||
      process.env.OPERATOR_JWT_SECRET;
    if (!secret) return null;
    const decoded = Buffer.from(state, 'base64url').toString('utf-8');
    const parts = decoded.split('.');
    if (parts.length !== 3) return null;
    const [consultantUserId, ts, hmac] = parts;
    const payload = `${consultantUserId}.${ts}`;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('hex')
      .slice(0, 32);
    if (!crypto.timingSafeEqual(Buffer.from(hmac), Buffer.from(expected))) return null;
    if (Date.now() - Number(ts) > STATE_TTL_MS) return null;
    return consultantUserId;
  } catch (_) {
    return null;
  }
};

const buildAuthorizeUrl = state => {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  if (!clientId) throw new Error('google_client_id_missing');
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', getRedirectUri());
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', SCOPES.join(' '));
  u.searchParams.set('access_type', 'offline');
  // `prompt=consent` fuerza que Google devuelva refresh_token aunque el
  // user ya haya autorizado antes.
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('state', state);
  u.searchParams.set('include_granted_scopes', 'true');
  return u.toString();
};

const exchangeCodeForTokens = async code => {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('google_credentials_missing');
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: getRedirectUri(),
      grant_type: 'authorization_code',
    }),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`token_exchange_failed: ${resp.status} ${txt.slice(0, 200)}`);
  }
  return resp.json();
};

const refreshAccessToken = async refreshToken => {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('google_credentials_missing');
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'refresh_token',
    }),
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    throw new Error(`refresh_failed: ${resp.status} ${txt.slice(0, 200)}`);
  }
  return resp.json();
};

const getUserInfo = async accessToken => {
  const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) return null;
  return resp.json();
};

const revokeToken = async token => {
  if (!token) return;
  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
    });
  } catch (_) {
    // mejor esfuerzo; si falla, no bloqueamos el disconnect local.
  }
};

module.exports = {
  SCOPES,
  signState,
  verifyState,
  buildAuthorizeUrl,
  exchangeCodeForTokens,
  refreshAccessToken,
  getUserInfo,
  revokeToken,
};
