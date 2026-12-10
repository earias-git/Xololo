// XOLOLO 2026-12-10 — Xololo CRM PR 3 motor de asignación.
//
// Regla, en orden de prioridad:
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
//   5. FALLBACK
//      Nadie match → se queda sin asignar. El fallback humano es earias
//      vía el email de OPS (ya recibe aviso del submit), y OPS puede
//      asignar manualmente desde /ops/contact.
//
// Devuelve { consultant, reason } o { consultant: null, reason: 'no_match' }.
//
// Notas:
//   - Siempre lee del pool `listConsultants({ onlyActive: true })` — un
//     consultor inactivo nunca recibe nuevos leads.
//   - Si varios consultores empatan en la misma regla, elige el primero
//     por orden de email (determinístico; PR 4 puede sumar round-robin).

const { listConsultants } = require('./consultantsStorage');
const { listTicketsByRequesterEmail } = require('./contactStorage');

const byEmail = (a, b) =>
  String(a.email || '').localeCompare(String(b.email || ''), 'es', { sensitivity: 'base' });

const chooseByHistory = async (ticket, pool) => {
  const email = ticket?.requester?.email;
  if (!email) return null;
  const previous = await listTicketsByRequesterEmail(email);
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

const chooseByCommunity = (ticket, pool) => {
  const hint = String(ticket?.context?.communityHint || '').trim().toLowerCase();
  if (!hint) return null;
  const matches = pool
    .filter(c =>
      Array.isArray(c.specialties?.communities) &&
      c.specialties.communities.some(v => String(v).toLowerCase() === hint)
    )
    .sort(byEmail);
  return matches[0] || null;
};

const chooseByState = (ticket, pool) => {
  const state = String(ticket?.context?.state || '').trim();
  if (!state) return null;
  const matches = pool
    .filter(c => Array.isArray(c.specialties?.states) && c.specialties.states.includes(state))
    .sort(byEmail);
  return matches[0] || null;
};

const chooseByTopic = (ticket, pool) => {
  const topic = String(ticket?.context?.topic || '').trim();
  if (!topic) return null;
  const matches = pool
    .filter(c => Array.isArray(c.specialties?.topics) && c.specialties.topics.includes(topic))
    .sort(byEmail);
  return matches[0] || null;
};

/**
 * Elige consultor para un ticket aplicando las reglas en orden.
 * Devuelve { consultant, reason } — consultant=null si no hubo match.
 */
const chooseConsultantForTicket = async (ticket, { poolOverride } = {}) => {
  const pool = poolOverride || (await listConsultants({ onlyActive: true }));
  if (!pool.length) return { consultant: null, reason: 'no_active_consultants' };

  const byHistory = await chooseByHistory(ticket, pool);
  if (byHistory) return { consultant: byHistory, reason: 'history' };

  const byCommunity = chooseByCommunity(ticket, pool);
  if (byCommunity) return { consultant: byCommunity, reason: 'community' };

  const byState = chooseByState(ticket, pool);
  if (byState) return { consultant: byState, reason: 'state' };

  const byTopic = chooseByTopic(ticket, pool);
  if (byTopic) return { consultant: byTopic, reason: 'topic' };

  return { consultant: null, reason: 'no_match' };
};

/**
 * Construye el shape `ticket.assignedTo` a partir del consultor elegido.
 * Si no hay consultor, devuelve null.
 */
const buildAssignedTo = ({ consultant, reason }) => {
  if (!consultant) return null;
  return {
    userId: consultant.userId,
    name: consultant.displayName || null,
    email: consultant.email || null,
    assignedAt: new Date().toISOString(),
    reason,
  };
};

module.exports = {
  chooseConsultantForTicket,
  buildAssignedTo,
};
