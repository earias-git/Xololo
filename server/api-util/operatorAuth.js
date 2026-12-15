// XOLOLO Fase 1C.3 — Autenticación de operadores Xololo.
// Password hashing (bcryptjs) + JWT de sesión (jsonwebtoken) +
// middleware para proteger endpoints de /admin.
//
// Secretos de env requeridos:
//   XOLOLO_ADMIN_JWT_SECRET  — HMAC secret para firmar JWTs (32+ chars)
//   XOLOLO_ADMIN_BOOTSTRAP_TOKEN — token usado SOLO una vez para crear
//     el primer super_admin cuando el directory está vacío.
//
// La cookie que se envía al browser:
//   nombre: xolo_admin_session
//   httpOnly, secure (en prod), sameSite='lax'
//   expira: 8 horas (sesión de operador)

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const { getOperatorById, updateOperator } = require('./operatorDirectory');
const { hasPermission } = require('./operatorRoles');

const BCRYPT_ROUNDS = 12;
const SESSION_COOKIE = 'xolo_admin_session';
const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000; // 8h

const getJwtSecret = () => {
  const s = process.env.XOLOLO_ADMIN_JWT_SECRET;
  if (!s || s.length < 32) {
    // eslint-disable-next-line no-console
    console.error('[operatorAuth] XOLOLO_ADMIN_JWT_SECRET faltante o <32 chars');
    return null;
  }
  return s;
};

// XOLOLO 2026-10-27: rotación de secreto sin invalidar sesiones vigentes.
// Durante rotación:
//   1. Setear XOLOLO_ADMIN_JWT_SECRET_PREV = valor viejo.
//   2. Setear XOLOLO_ADMIN_JWT_SECRET = valor nuevo (openssl rand -hex 32).
//   3. Deploy: sesiones nuevas firman con el nuevo; sesiones viejas (hasta
//      8h) verifican con PREV.
//   4. Tras 8h, eliminar XOLOLO_ADMIN_JWT_SECRET_PREV.
const getJwtVerifySecrets = () => {
  const current = getJwtSecret();
  const prev = process.env.XOLOLO_ADMIN_JWT_SECRET_PREV;
  const list = [current];
  if (prev && prev.length >= 32 && prev !== current) list.push(prev);
  return list.filter(Boolean);
};

// ============================================================
// Password hashing
// ============================================================

const hashPassword = async plain => {
  if (!plain || typeof plain !== 'string' || plain.length < 10) {
    throw new Error('password_too_short');
  }
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
};

const verifyPassword = async (plain, hash) => {
  if (!plain || !hash) return false;
  try {
    return await bcrypt.compare(plain, hash);
  } catch (e) {
    return false;
  }
};

// ============================================================
// JWT de sesión
// ============================================================

/**
 * Firma un JWT para un operator ya autenticado. Claims:
 *   sub: operator id
 *   email, name, role
 *   mfaVerified: boolean (Fase 1C.4 lo pone true tras TOTP)
 *   iat, exp (8h)
 */
const signSession = operator => {
  const secret = getJwtSecret();
  if (!secret) throw new Error('jwt_secret_missing');
  return jwt.sign(
    {
      sub: operator.id,
      email: operator.email,
      name: operator.name,
      role: operator.role,
      mfaVerified: !operator.mfaEnabled, // si no tiene MFA, considerar ya "verificado"
    },
    secret,
    { expiresIn: Math.floor(SESSION_MAX_AGE_MS / 1000) }
  );
};

const verifySession = token => {
  const secrets = getJwtVerifySecrets();
  if (secrets.length === 0) return null;
  for (const secret of secrets) {
    try {
      return jwt.verify(token, secret);
    } catch (_) {
      // Sigue con el siguiente secreto (soporte de rotación).
    }
  }
  return null;
};

/**
 * Setea cookie de sesión en la respuesta.
 */
const setSessionCookie = (res, token) => {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE_MS,
    path: '/',
  });
};

const clearSessionCookie = res => {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
};

// ============================================================
// Middleware: requireOperator
// ============================================================

/**
 * Middleware que valida la cookie de sesión y adjunta el operator
 * actualizado a req.operator. Opciones:
 *   roles: Array<string> — si se pasa, exige que operator.role esté
 *     en la lista. Default: cualquier rol válido.
 *   requireMfa: boolean — si true, exige mfaVerified. Default true
 *     (todos los endpoints sensibles requieren MFA).
 *   permission: {module, action} — valida permiso específico.
 *
 * Devuelve 401 si no hay cookie / cookie inválida / operator suspendido.
 * Devuelve 403 si el rol/permiso no autoriza.
 */
const requireOperator = (opts = {}) => async (req, res, next) => {
  const { roles, requireMfa = true, permission } = opts;

  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) {
    return res.status(401).json({ error: 'unauthenticated' });
  }
  const payload = verifySession(token);
  if (!payload || !payload.sub) {
    return res.status(401).json({ error: 'invalid_session' });
  }
  if (requireMfa && !payload.mfaVerified) {
    return res.status(401).json({ error: 'mfa_required' });
  }

  // Re-fetch del operator — por si lo suspendieron o le cambiaron rol
  // después de que la cookie se emitió. Fuente de verdad = directory.
  const operator = await getOperatorById(payload.sub);
  if (!operator) {
    return res.status(401).json({ error: 'operator_not_found' });
  }
  if (operator.suspendedAt) {
    return res.status(401).json({ error: 'operator_suspended' });
  }

  if (roles && !roles.includes(operator.role)) {
    return res.status(403).json({ error: 'role_not_allowed' });
  }
  if (permission) {
    const ok = hasPermission(
      operator.role,
      permission.module,
      permission.action,
      operator.permissionsOverrides || []
    );
    if (!ok) {
      return res.status(403).json({ error: 'permission_denied' });
    }
  }

  req.operator = operator;
  // Expone el payload JWT a los handlers (en especial mfaVerified, que
  // no vive en el directory R2 — es un claim de la sesión actual).
  req.sessionPayload = payload;
  next();
};

// XOLOLO 2026-12-15 — PR 16d: wrapper que permite:
//   - super_admin / admin: pasar sin restricciones (como requireOperator
//     con requireMfa:false).
//   - consultor_xololo: pasar SOLO si el :userId del path pertenece a
//     la cartera del consultor (asignación explícita vía
//     metadata.xololoConsultant.userId).
//   - cualquier otro rol: 403.
//
// Se usa en endpoints read-only del 360 que queremos exponer a
// consultores de su propia cartera (profile, en adelante también
// notes/history). Los write endpoints (suspend, impersonate, resync)
// siguen con requireOperator() normal — super admin only.
const requireOperatorOrConsultantForSeller = () => async (req, res, next) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return res.status(401).json({ error: 'unauthenticated' });
  const payload = verifySession(token);
  if (!payload || !payload.sub)
    return res.status(401).json({ error: 'invalid_session' });

  const operator = await getOperatorById(payload.sub);
  if (!operator) return res.status(401).json({ error: 'operator_not_found' });
  if (operator.suspendedAt)
    return res.status(401).json({ error: 'operator_suspended' });

  const role = operator.role;
  const ADMIN_ROLES = new Set(['super_admin', 'admin']);
  if (ADMIN_ROLES.has(role)) {
    req.operator = operator;
    req.sessionPayload = payload;
    return next();
  }
  if (role !== 'consultor_xololo') {
    return res.status(403).json({ error: 'role_not_allowed' });
  }

  // Gate adicional: verificar cartera. Lazy-require para no romper el
  // ciclo de módulos (operatorAuth es cargado desde muchos lados).
  const sellerUserId = req.params?.userId || req.params?.sellerUserId;
  if (!sellerUserId) return res.status(400).json({ error: 'user_id_required' });
  try {
    const { getAssignedConsultant } = require('./sellerConsultantAssignment');
    const assignment = await getAssignedConsultant(sellerUserId);
    if (!assignment?.userId) {
      return res.status(403).json({ error: 'seller_not_in_portfolio' });
    }
    // La asignación guardó `consultant.userId` que corresponde a
    // `operator.id` (ver server/api/ops-consultor.js:resolveMyConsultant).
    if (assignment.userId !== operator.id) {
      return res.status(403).json({ error: 'seller_not_in_portfolio' });
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[requireOperatorOrConsultantForSeller]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }

  req.operator = operator;
  req.sessionPayload = payload;
  return next();
};

// ============================================================
// Login flow (sin MFA aún — Fase 1C.4 agrega el 2do factor)
// ============================================================

/**
 * Login: verifica email+password, actualiza lastLoginAt, firma JWT,
 * setea cookie. Devuelve objeto operator sin campos sensibles.
 * Si el operator tiene MFA habilitada, el JWT se emite con
 * mfaVerified=false y el frontend debe redirigir a /admin/mfa-verify
 * para completar el segundo factor antes de poder navegar.
 */
const performLogin = async (res, { email, password }) => {
  const { getOperatorByEmail } = require('./operatorDirectory');
  const operator = await getOperatorByEmail(email);
  if (!operator) return { ok: false, error: 'invalid_credentials' };
  if (operator.suspendedAt) return { ok: false, error: 'operator_suspended' };
  if (!operator.passwordHash) return { ok: false, error: 'password_not_set' };
  const passOk = await verifyPassword(password, operator.passwordHash);
  if (!passOk) return { ok: false, error: 'invalid_credentials' };

  // XOLOLO 2026-12-14: consultor_xololo requiere confirmar su cuenta
  // por magic link antes de poder loguearse. Otros roles o cuentas
  // viejas sin el campo (confirmedAt === undefined) pasan.
  if (operator.role === 'consultor_xololo' && operator.confirmedAt === null) {
    return { ok: false, error: 'account_not_confirmed' };
  }

  await updateOperator(operator.id, { lastLoginAt: new Date().toISOString() });

  const token = signSession(operator);
  setSessionCookie(res, token);

  return {
    ok: true,
    operator: {
      id: operator.id,
      email: operator.email,
      name: operator.name,
      role: operator.role,
      mfaEnabled: operator.mfaEnabled,
      mfaVerified: !operator.mfaEnabled,
    },
  };
};

const performLogout = res => {
  clearSessionCookie(res);
};

module.exports = {
  // Password
  hashPassword,
  verifyPassword,
  BCRYPT_ROUNDS,

  // Session
  signSession,
  verifySession,
  setSessionCookie,
  clearSessionCookie,
  SESSION_COOKIE,
  SESSION_MAX_AGE_MS,

  // Middleware
  requireOperator,
  requireOperatorOrConsultantForSeller,

  // Flows
  performLogin,
  performLogout,

  // Config check
  getJwtSecret,
};
