// XOLOLO 2026-12-10 — Xololo CRM PR 3 motor de asignación.
//
// Regla, en orden de prioridad:
//   0. STICKINESS POR SELLER ← PR 14
//      Si el requester trae userId Sharetribe (ej. /soporte autenticado),
//      buscamos tickets previos del mismo userId; si ya tuvo consultor
//      activo, se le asigna al mismo. Garantiza que el consultor que
//      capturó al seller también lo atiende cuando pide soporte.
//   1. HISTORIAL
//      Si el requester (por email) ya tuvo un consultor activo en un
//      ticket anterior, se asigna al mismo. Mantiene la relación
//      personal y evita que el buyer "cambie de interlocutor".
//   2. COMUNIDAD
//      Si el ticket trae communityHint (ej. "opf") y existe un consultor
//      activo con esa comunidad en specialties.communities → ese.
//   3. ESTADO
//      Si el ticket trae state y hay consultor activo que lista ese
//      estado en specialties.states → ese.
//   4. TEMA
//      Si el topic del ticket está en specialties.topics de algún
//      consultor activo → ese.
//   5. FALLBACK ← PR 5
//      Si ninguna regla anterior encontró match y la env
//      FALLBACK_CONSULTANT_USER_ID apunta a un consultor activo, se le
//      asigna con reason='fallback'. En la práctica es Enrique Arias:
//      catch-all nacional.
//   6. NO MATCH
//      Si no hay fallback configurado o el fallback no está activo,
//      el ticket queda sin asignar. OPS puede asignar manualmente desde
//      /ops/contact.
//
// Devuelve { consultant, reason } o { consultant: null, reason: 'no_match' }.
//
// Notas:
//   - Siempre lee del pool `listConsultants({ onlyActive: true })` — un
//     consultor inactivo nunca recibe nuevos leads.
//   - Si varios consultores empatan en la misma regla, elige el primero
//     por orden de email (determinístico; PR 4 puede sumar round-robin).

const { listConsultants } = require('./consultantsStorage');
const {
  listTicketsByRequesterEmail,
  listTicketsByUserId,
} = require('./contactStorage');

const byEmail = (a, b) =>
  String(a.email || '').localeCompare(String(b.email || ''), 'es', { sensitivity: 'base' });

// XOLOLO 2026-12-21 — Bug recurrente CRM autoasignación: el match de
// estado era exact-match (`includes()`), así que un consultor con
// "Queretaro" sin acento no matcheaba contra un ticket "Querétaro"
// (y viceversa). Lo mismo pasaba con abreviaturas como "Qro" / "CDMX".
//
// Fix: normalizar ambos lados antes de comparar:
//   1. Trim + lowercase.
//   2. Quitar acentos (NFD).
//   3. Expandir aliases comunes a su nombre canónico SAT.
//
// Nota: cualquier otro match por string (community, topic) también se
// normaliza aquí para que no se repita el bug fuera de state.
const stripAccents = s =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const normKey = s => stripAccents(String(s || '').trim().toLowerCase());

// Aliases comunes → nombre canónico (case/accent insensitive). Las claves
// ya están normalizadas (lowercase, sin acentos). LOCKED-light: agregar
// más a medida que OPS reporte usuarios que los escriban distinto.
const STATE_ALIASES = {
  qro: 'queretaro',
  queretaro: 'queretaro',
  cdmx: 'ciudad de mexico',
  'df': 'ciudad de mexico',
  edomex: 'estado de mexico',
  'edo mex': 'estado de mexico',
  'edo. mex.': 'estado de mexico',
  'edo. mex': 'estado de mexico',
  'estado de mexico': 'estado de mexico',
  bcs: 'baja california sur',
  bc: 'baja california',
  slp: 'san luis potosi',
  nl: 'nuevo leon',
  qroo: 'quintana roo',
  'qroo.': 'quintana roo',
};

const normalizeState = raw => {
  const k = normKey(raw);
  if (!k) return '';
  return STATE_ALIASES[k] || k;
};

const stateMatches = (stateA, stateB) =>
  !!stateA && !!stateB && normalizeState(stateA) === normalizeState(stateB);

const stateInList = (list, state) => {
  if (!Array.isArray(list) || list.length === 0 || !state) return false;
  const want = normalizeState(state);
  return list.some(s => normalizeState(s) === want);
};

const chooseByHistory = async (ticket, pool) => {
  const email = ticket?.requester?.email;
  if (!email) return null;
  let previous;
  try {
    previous = await listTicketsByRequesterEmail(email);
  } catch (e) {
    // Silent-fail: si R2 no responde, dejamos que las reglas
    // siguientes (state, community, topic, fallback) corran.
    // eslint-disable-next-line no-console
    console.warn('[contactAssignment.chooseByHistory]', e?.message);
    return null;
  }
  // Excluye el ticket actual (si ya está indexado, por race condition).
  const priors = previous.filter(p => p.id !== ticket.id && p.assignedTo?.userId);
  if (!priors.length) return null;
  // Busca al consultor del ticket más reciente que siga activo.
  const activeById = new Map(pool.map(c => [c.userId, c]));
  for (const prior of priors) {
    const uid = prior.assignedTo?.userId;
    if (uid && activeById.has(uid)) return activeById.get(uid);
  }
  return null;
};

// XOLOLO 2026-12-11 — PR 14: stickiness por userId Sharetribe. Útil para
// tickets de /soporte donde el requester es un user autenticado: lo
// rutea al mismo consultor que lo capturó originalmente.
const chooseByUserId = async (ticket, pool) => {
  const uid = ticket?.requester?.userId;
  if (!uid) return null;
  const priors = await listTicketsByUserId(uid);
  const withConsultant = priors.filter(p => p.id !== ticket.id && p.assignedTo?.userId);
  if (!withConsultant.length) return null;
  // Ordena desc por createdAt y toma el consultor del ticket más
  // reciente que siga activo.
  withConsultant.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const activeById = new Map(pool.map(c => [c.userId, c]));
  for (const prior of withConsultant) {
    const cid = prior.assignedTo?.userId;
    if (cid && activeById.has(cid)) return activeById.get(cid);
  }
  return null;
};

const chooseByCommunity = (ticket, pool) => {
  const hint = normKey(ticket?.context?.communityHint);
  if (!hint) return null;
  const matches = pool
    .filter(c =>
      Array.isArray(c.specialties?.communities) &&
      c.specialties.communities.some(v => normKey(v) === hint)
    )
    .sort(byEmail);
  return matches[0] || null;
};

const chooseByState = (ticket, pool) => {
  const state = String(ticket?.context?.state || '').trim();
  if (!state) return null;
  const matches = pool
    .filter(c => stateInList(c.specialties?.states, state))
    .sort(byEmail);
  return matches[0] || null;
};

const chooseByTopic = (ticket, pool) => {
  const topic = normKey(ticket?.context?.topic);
  if (!topic) return null;
  const matches = pool
    .filter(
      c =>
        Array.isArray(c.specialties?.topics) &&
        c.specialties.topics.some(t => normKey(t) === topic)
    )
    .sort(byEmail);
  return matches[0] || null;
};

// XOLOLO 2026-12-11 — PR 5: fallback por env. Devuelve el consultor
// cuyo userId coincide con FALLBACK_CONSULTANT_USER_ID, siempre que esté
// en el pool activo. En la práctica Enrique Arias. Si no está seteado
// o no existe en el pool activo, devuelve null (sigue siendo no_match).
const chooseFallback = pool => {
  const fallbackUserId = String(process.env.FALLBACK_CONSULTANT_USER_ID || '').trim();
  if (!fallbackUserId) return null;
  return pool.find(c => c.userId === fallbackUserId) || null;
};

/**
 * Elige consultor para un ticket aplicando las reglas en orden.
 * Devuelve { consultant, reason } — consultant=null si no hubo match.
 */
const chooseConsultantForTicket = async (ticket, { poolOverride } = {}) => {
  const pool = poolOverride || (await listConsultants({ onlyActive: true }));
  if (!pool.length) return { consultant: null, reason: 'no_active_consultants' };

  // XOLOLO 2026-12-21 — bug fix CRM recurrente: las reglas de stickiness
  // (regla 0 explicit_portfolio y regla 1 stickiness_user) SOLO aplican
  // cuando el ticket viene de un canal de SELLER AUTENTICADO (/soporte,
  // source='seller_support'). Para tickets de `/contacto` (lead nuevo,
  // source='web_form') SIEMPRE debe ganar la geografía/especialidad,
  // aunque el email coincida con un user o seller existente. Un prospect
  // escribiendo a /contacto es un lead nuevo; NO debe cortocircuitarse al
  // consultor histórico. Si el email era seller y ya había consultor,
  // esa relación se honra desde /soporte, no desde /contacto.
  const source = ticket?.source || 'web_form';
  const isSupportChannel = source === 'seller_support';

  if (isSupportChannel) {
    // Regla 0 — asignación explícita seller→consultor (PR 16b).
    const sellerUserId = ticket?.linkedSeller?.userId || ticket?.requester?.userId;
    if (sellerUserId) {
      try {
        const { getAssignedConsultant } = require('./sellerConsultantAssignment');
        const explicit = await getAssignedConsultant(sellerUserId);
        if (explicit?.userId) {
          const match = pool.find(c => c.userId === explicit.userId);
          if (match) return { consultant: match, reason: 'explicit_portfolio' };
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[contactAssignment.explicit]', e?.message);
      }
    }

    // Regla 1 — stickiness por userId Sharetribe (PR 14).
    const byUserId = await chooseByUserId(ticket, pool);
    if (byUserId) return { consultant: byUserId, reason: 'stickiness_user' };

    // Regla 2 — history por email del requester (prior tickets).
    const byHistory = await chooseByHistory(ticket, pool);
    if (byHistory) return { consultant: byHistory, reason: 'history' };
  }

  const byCommunity = chooseByCommunity(ticket, pool);
  if (byCommunity) return { consultant: byCommunity, reason: 'community' };

  const byState = chooseByState(ticket, pool);
  if (byState) return { consultant: byState, reason: 'state' };

  const byTopic = chooseByTopic(ticket, pool);
  if (byTopic) return { consultant: byTopic, reason: 'topic' };

  const fallback = chooseFallback(pool);
  if (fallback) return { consultant: fallback, reason: 'fallback' };

  return { consultant: null, reason: 'no_match' };
};

/**
 * Construye el shape `ticket.assignedTo` a partir del consultor elegido.
 * Si no hay consultor, devuelve null.
 *
 * PR 5: captura snapshot de `calendlyUrl` del consultor al momento de
 * asignar. Así si el consultor cambia su link después, el prospecto que
 * ya recibió el ack sigue teniendo un link válido.
 */
const buildAssignedTo = ({ consultant, reason }) => {
  if (!consultant) return null;
  return {
    userId: consultant.userId,
    name: consultant.displayName || null,
    email: consultant.email || null,
    calendlyUrl: consultant.calendlyUrl || null,
    assignedAt: new Date().toISOString(),
    reason,
  };
};

module.exports = {
  chooseConsultantForTicket,
  buildAssignedTo,
  // Expuestos para tests + diag CRM.
  normalizeState,
  stateMatches,
  stateInList,
  STATE_ALIASES,
};
