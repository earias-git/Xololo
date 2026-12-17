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

// XOLOLO ADR-013 PR A — normalizadores para file fiscal/legal del consultor.
const CONSULTANT_ROLES = new Set(['CX', 'CXL']);
const CONSULTANT_PERSONAS = new Set(['PF', 'PM']);
const CONSULTANT_PAY_MODES = new Set(['factura', 'honorarios', 'asimilado', 'comision']);
const CONSULTANT_STATUSES = new Set(['active', 'inactive', 'resigned']);
const CXL_SCOPE_TYPES = new Set(['community', 'state', 'region']);

const trimmedOrNull = (v, max = 300) => {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};

const normalizeFiscalProfile = next => {
  // Shape del "file fiscal" del consultor — todos opcionales. Si un
  // campo no viene en next, respetamos el existente en el merge global.
  const out = {};
  if (next.tipoPersona !== undefined) {
    const v = String(next.tipoPersona || '').toUpperCase();
    out.tipoPersona = CONSULTANT_PERSONAS.has(v) ? v : null;
  }
  if (next.rfc !== undefined) {
    out.rfc = trimmedOrNull(String(next.rfc || '').toUpperCase().replace(/\s+/g, ''), 13);
  }
  if (next.razonSocial !== undefined) out.razonSocial = trimmedOrNull(next.razonSocial, 300);
  if (next.regimenFiscal !== undefined) out.regimenFiscal = trimmedOrNull(next.regimenFiscal, 4);
  if (next.cpFiscal !== undefined) {
    const v = String(next.cpFiscal || '').trim();
    out.cpFiscal = /^\d{5}$/.test(v) ? v : null;
  }
  if (next.estadoFiscal !== undefined) out.estadoFiscal = trimmedOrNull(next.estadoFiscal, 60);
  if (next.municipioFiscal !== undefined) {
    out.municipioFiscal = trimmedOrNull(next.municipioFiscal, 120);
  }
  if (next.modoPago !== undefined) {
    const v = String(next.modoPago || '').toLowerCase();
    out.modoPago = CONSULTANT_PAY_MODES.has(v) ? v : null;
  }
  return out;
};

const normalizeOperador = next => {
  // Operador = persona física responsable cuando el consultor es PM.
  if (next.operador === undefined) return undefined;
  if (next.operador === null) return null;
  const o = next.operador || {};
  return {
    nombre: trimmedOrNull(o.nombre, 200),
    email: trimmedOrNull(String(o.email || '').toLowerCase(), 200),
    puesto: trimmedOrNull(o.puesto, 120),
  };
};

const normalizeLeaderScope = next => {
  // Solo aplicable cuando role=CXL. Define sobre qué ámbito lidera.
  if (next.leaderScope === undefined) return undefined;
  if (next.leaderScope === null) return null;
  const s = next.leaderScope || {};
  const type = CXL_SCOPE_TYPES.has(s.type) ? s.type : null;
  if (!type) return null;
  return { type, value: trimmedOrNull(s.value, 120) };
};

const normalizeRole = next => {
  if (next.role === undefined) return undefined;
  const v = String(next.role || '').toUpperCase();
  return CONSULTANT_ROLES.has(v) ? v : 'CX';
};

const normalizeStatus = next => {
  if (next.status === undefined) return undefined;
  const v = String(next.status || '').toLowerCase();
  return CONSULTANT_STATUSES.has(v) ? v : 'active';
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
  // ADR-013 PR A — file fiscal y legal del consultor. Patches
  // parciales: si next no trae el campo, conservamos el existing.
  const fiscalPatch = normalizeFiscalProfile(next);
  const existingFiscal = {
    tipoPersona: existing?.tipoPersona || null,
    rfc: existing?.rfc || null,
    razonSocial: existing?.razonSocial || null,
    regimenFiscal: existing?.regimenFiscal || null,
    cpFiscal: existing?.cpFiscal || null,
    estadoFiscal: existing?.estadoFiscal || null,
    municipioFiscal: existing?.municipioFiscal || null,
    modoPago: existing?.modoPago || null,
  };
  const mergedFiscal = { ...existingFiscal, ...fiscalPatch };

  const operadorPatch = normalizeOperador(next);
  const operador =
    operadorPatch === undefined
      ? existing?.operador || null
      : operadorPatch;

  const rolePatch = normalizeRole(next);
  const role =
    rolePatch === undefined ? existing?.role || 'CX' : rolePatch;

  const leaderScopePatch = normalizeLeaderScope(next);
  const leaderScope =
    leaderScopePatch === undefined
      ? existing?.leaderScope || null
      : leaderScopePatch;

  const cxlUserId =
    next.cxlUserId === undefined
      ? existing?.cxlUserId || null
      : trimmedOrNull(next.cxlUserId, 64);

  const statusPatch = normalizeStatus(next);
  const status =
    statusPatch === undefined ? existing?.status || 'active' : statusPatch;

  const resignedAt =
    next.resignedAt === undefined
      ? existing?.resignedAt || null
      : next.resignedAt || null;
  const resignedReason =
    next.resignedReason === undefined
      ? existing?.resignedReason || null
      : trimmedOrNull(next.resignedReason, 500);

  const contratoFirmado =
    typeof next.contratoFirmado === 'boolean'
      ? next.contratoFirmado
      : existing?.contratoFirmado === true;
  const contratoFirmadoAt =
    next.contratoFirmadoAt === undefined
      ? existing?.contratoFirmadoAt || null
      : next.contratoFirmadoAt || null;

  // status 'resigned' implica isActive=false; sincronizar para que el
  // motor de asignación lo saque del pool activo.
  const isActive =
    status === 'resigned'
      ? false
      : status === 'inactive'
      ? false
      : typeof next.isActive === 'boolean'
      ? next.isActive
      : existing?.isActive ?? true;

  const merged = {
    ...(existing || {}),
    ...next,
    calendlyUrl,
    promoVideoUrl,
    specialties: mergedSpecialties,
    // File fiscal y legal (ADR-013 PR A)
    ...mergedFiscal,
    operador,
    role,
    leaderScope: role === 'CXL' ? leaderScope : null,
    cxlUserId: role === 'CX' ? cxlUserId : null,
    contratoFirmado,
    contratoFirmadoAt,
    status,
    resignedAt,
    resignedReason,
    isActive,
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
  // ADR-013 PR A — expuestos para validación en los endpoints admin.
  CONSULTANT_ROLES,
  CONSULTANT_PERSONAS,
  CONSULTANT_PAY_MODES,
  CONSULTANT_STATUSES,
  CXL_SCOPE_TYPES,
};
