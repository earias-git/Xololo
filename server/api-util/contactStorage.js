// XOLOLO 2026-12-10 — Xololo CRM PR 1 storage de tickets de contacto.
//
// Mismo patrón que quotesStorage: R2 con 3 índices que se escriben en
// paralelo al crear. Para PR 1 no necesitamos todos los índices, pero los
// dejamos listos para PR 2 (inbox de consultores) y PR 3 (asignación).
//
//   contact/by-id/{id}.json              ← fuente de verdad
//   contact/by-token/{token}.json        ← alias { id } para resolución
//                                          pública (inbound email en PR 5)
//   contact/open/{createdAtDesc}-{id}.json
//                                        ← cola de no-asignados y abiertos,
//                                          listado en /ops/contact
//
// Las 3 copias contienen el JSON completo. Para PR 2 agregaremos
// contact/by-consultant/{userId}/... al asignar.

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

const keyById = id => `contact/by-id/${id}.json`;
const keyByToken = token => `contact/by-token/${token}.json`;
const keyOpenPrefix = () => `contact/open/`;
const keyOpen = (createdAt, id) => {
  const secs = Math.floor(new Date(createdAt).getTime() / 1000);
  const desc = String(99999999999 - secs).padStart(11, '0');
  return `${keyOpenPrefix()}${desc}-${id}.json`;
};

// XOLOLO 2026-12-10 — PR 3 historial por requester. Hash del email con
// SHA-256 trunc a 16 chars para que el prefijo sea estable y no exponga
// el email en el keyspace. Un lead posterior con el mismo correo puede
// descubrir al consultor que atendió al primero y seguir con él.
const emailHash = email => {
  const normalized = String(email || '').trim().toLowerCase();
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
};
const keyByEmailPrefix = email => `contact/by-email/${emailHash(email)}/`;
const keyByEmail = (email, id) => `${keyByEmailPrefix(email)}${id}.json`;

// XOLOLO 2026-12-11 — PR 8: índice por consultor asignado. Cuando el
// consultor entra a /ops/consultor vemos sus tickets (inbound o
// outbound). El prefijo por userId facilita pagination y evita scanear
// toda la bucket.
const keyByConsultantPrefix = userId => `contact/by-consultant/${userId}/`;
const keyByConsultant = (userId, createdAt, id) => {
  const secs = Math.floor(new Date(createdAt).getTime() / 1000);
  const desc = String(99999999999 - secs).padStart(11, '0');
  return `${keyByConsultantPrefix(userId)}${desc}-${id}.json`;
};

// XOLOLO 2026-12-11 — PR 14: índice por user Sharetribe (requester o
// convertedToSellerId). Permite listar los tickets del seller logueado
// en /soporte, y futuras consultas tipo "historial del seller X".
const keyBySharetribeUserPrefix = userId => `contact/by-sharetribe-user/${userId}/`;
const keyBySharetribeUser = (userId, createdAt, id) => {
  const secs = Math.floor(new Date(createdAt).getTime() / 1000);
  const desc = String(99999999999 - secs).padStart(11, '0');
  return `${keyBySharetribeUserPrefix(userId)}${desc}-${id}.json`;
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

const createTicket = async ticket => {
  const writes = [
    putObject(keyById(ticket.id), ticket),
    putObject(keyByToken(ticket.token), { id: ticket.id }),
    putObject(keyOpen(ticket.createdAt, ticket.id), ticket),
  ];
  // Índice por email solo si hay email del requester — PR 3 lo usa para
  // reconocer "mismo buyer que ya habíamos atendido" y mantener el
  // consultor.
  if (ticket.requester?.email) {
    writes.push(
      putObject(keyByEmail(ticket.requester.email, ticket.id), {
        id: ticket.id,
        createdAt: ticket.createdAt,
        assignedTo: ticket.assignedTo || null,
      })
    );
  }
  // PR 8: índice por consultor asignado. Si ya trae assignedTo (ej.
  // ticket outbound creado por el consultor), escribimos alias desde
  // el inicio. Inbound tickets escriben este alias después, cuando el
  // motor asigna o se asigna manual.
  if (ticket.assignedTo?.userId) {
    writes.push(
      putObject(keyByConsultant(ticket.assignedTo.userId, ticket.createdAt, ticket.id), ticket)
    );
  }
  // PR 14: índice por user Sharetribe. Si el ticket fue creado por un
  // user autenticado (ej. /soporte), guardamos alias para que él vea
  // sus propios tickets. También se escribe cuando convertedToSellerId
  // se setea más tarde (PR 9), vía updateTicket.
  const strUserId = ticket.requester?.userId || ticket.convertedToSellerId;
  if (strUserId) {
    writes.push(
      putObject(keyBySharetribeUser(strUserId, ticket.createdAt, ticket.id), ticket)
    );
  }
  await Promise.all(writes);
  return ticket;
};

// Devuelve los tickets previos del mismo requester (mismo email), más
// recientes primero. PR 3 lo usa para "stickiness" de consultor.
const listTicketsByRequesterEmail = async email => {
  if (!email) return [];
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: keyByEmailPrefix(email),
      MaxKeys: 100,
    })
  );
  const aliases = (resp.Contents || []).map(c => c.Key);
  const aliasObjs = await Promise.all(aliases.map(k => getObjectJson(k).catch(() => null)));
  // El alias ya lleva assignedTo/createdAt; si quieres el ticket completo
  // leer by-id/{id}. Devolvemos la vista ligera para el motor.
  return aliasObjs
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
};

// Re-persiste un ticket (actualiza by-id y la copia en la cola abierta
// si aún existe). No borra por sí solo el keyOpen — para eso llamar
// markTicketClosed, que mueve el ticket fuera de la cola abierta.
//
// PR 8: si el ticket trae assignedTo.userId, también actualiza el alias
// por consultor. Esto garantiza que /ops/consultor/tickets siempre
// refleje el estado más reciente.
const updateTicket = async ticket => {
  ticket.updatedAt = new Date().toISOString();
  await putObject(keyById(ticket.id), ticket);
  if (ticket.status === 'open' || ticket.status === 'in_progress') {
    await putObject(keyOpen(ticket.createdAt, ticket.id), ticket);
  }
  if (ticket.assignedTo?.userId) {
    await putObject(
      keyByConsultant(ticket.assignedTo.userId, ticket.createdAt, ticket.id),
      ticket
    );
  }
  // PR 14: mantén alias por user Sharetribe (requester.userId o
  // convertedToSellerId). Permite que PR 9 propague el alias cuando
  // se setea convertedToSellerId por auto-link.
  const strUserId = ticket.requester?.userId || ticket.convertedToSellerId;
  if (strUserId) {
    await putObject(
      keyBySharetribeUser(strUserId, ticket.createdAt, ticket.id),
      ticket
    );
  }
  return ticket;
};

// Transición a 'closed' / 'resolved': actualiza by-id y borra la copia
// de la cola abierta para que no siga apareciendo en /ops/contact.
const markTicketClosed = async (ticket, { by, reason } = {}) => {
  ticket.status = 'closed';
  ticket.closedAt = new Date().toISOString();
  ticket.updatedAt = ticket.closedAt;
  ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
  ticket.history.push({
    at: ticket.closedAt,
    by: by || 'ops',
    type: 'closed',
    note: reason || null,
  });
  await putObject(keyById(ticket.id), ticket);
  try {
    await deleteObject(keyOpen(ticket.createdAt, ticket.id));
  } catch (_) {
    // puede ya no existir si se procesó antes; no es error.
  }
  return ticket;
};

// XOLOLO 2026-12-15 — PR 16a: resuelto (distinto a cerrado). Cerrado =
// "no era un lead válido o no respondió". Resuelto = consultoría cumplida,
// hay rating + notas. Sale de la cola abierta igual que closed pero
// mantiene status='resolved' + conserva resolution + alias indexados.
const markTicketResolved = async (ticket, { by } = {}) => {
  ticket.status = 'resolved';
  ticket.updatedAt = new Date().toISOString();
  await putObject(keyById(ticket.id), ticket);
  // Re-persistir alias (consultor + sharetribe user) para que el
  // historial indexado refleje el ticket como resuelto con rating.
  if (ticket.assignedTo?.userId) {
    await putObject(
      keyByConsultant(ticket.assignedTo.userId, ticket.createdAt, ticket.id),
      ticket
    );
  }
  const strUserId = ticket.requester?.userId || ticket.convertedToSellerId;
  if (strUserId) {
    await putObject(
      keyBySharetribeUser(strUserId, ticket.createdAt, ticket.id),
      ticket
    );
  }
  try {
    await deleteObject(keyOpen(ticket.createdAt, ticket.id));
  } catch (_) {
    // ya no existe → ok (resolver 2 veces es idempotente).
  }
  // eslint-disable-next-line no-unused-vars
  const _by = by;
  return ticket;
};

const getTicketById = async id => getObjectJson(keyById(id));

const getTicketByToken = async token => {
  const alias = await getObjectJson(keyByToken(token));
  if (!alias?.id) return null;
  return getTicketById(alias.id);
};

const listOpenTickets = async ({ limit = 50, continuationToken } = {}) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: keyOpenPrefix(),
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

const deleteTicket = async ticket => {
  await Promise.all([
    deleteObject(keyById(ticket.id)),
    deleteObject(keyByToken(ticket.token)),
    deleteObject(keyOpen(ticket.createdAt, ticket.id)),
  ]);
};

// XOLOLO 2026-12-11 — PR 9: marca todos los prospects con el mismo email
// como convertidos a seller (unclaimed → claimed). Idempotente: si ya
// tenían convertedToSellerId no los toca. Devuelve los ids afectados.
//
// Se llama desde:
//   · /api/crm/claim-me — después del login del user Sharetribe, con
//     email + userId verificados por el SDK del server.
//   · /api/admin/contact/:id/link-user — override manual desde OPS.
//   · /api/ops/consultor/prospects/:id/link-user — override desde el
//     dashboard del consultor (solo si es suyo).
const linkProspectsByEmail = async (email, sellerUserId, { by = 'system', note = null } = {}) => {
  if (!email || !sellerUserId) return { linked: 0, ids: [] };
  const priors = await listTicketsByRequesterEmail(email);
  if (!priors.length) return { linked: 0, ids: [] };
  const now = new Date().toISOString();
  const ids = [];
  for (const prior of priors) {
    const full = await getTicketById(prior.id);
    if (!full) continue;
    if (full.convertedToSellerId) continue; // ya claimed
    full.convertedToSellerId = sellerUserId;
    full.convertedAt = now;
    full.history = Array.isArray(full.history) ? full.history : [];
    full.history.push({
      at: now,
      by,
      type: 'converted_to_seller',
      note: note || `userId=${sellerUserId}`,
    });
    try {
      await updateTicket(full);
      ids.push(full.id);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[contactStorage.linkProspectsByEmail]', full.id, e?.message);
    }
  }
  return { linked: ids.length, ids };
};

// XOLOLO 2026-12-11 — PR 9: link manual a un ticket específico por su id.
const linkProspectToSeller = async (ticketId, sellerUserId, { by = 'ops', note = null } = {}) => {
  const ticket = await getTicketById(ticketId);
  if (!ticket) throw new Error('ticket_not_found');
  const now = new Date().toISOString();
  ticket.convertedToSellerId = sellerUserId;
  ticket.convertedAt = now;
  ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
  ticket.history.push({
    at: now,
    by,
    type: 'converted_to_seller',
    note: note || `userId=${sellerUserId}`,
  });
  await updateTicket(ticket);
  return ticket;
};

// XOLOLO 2026-12-11 — PR 14: tickets del user Sharetribe (requester o
// convertedToSellerId). Ordenados desc. Usado por /api/support/my-tickets
// y por el motor de asignación para stickiness.
const listTicketsByUserId = async (userId, { limit = 200 } = {}) => {
  if (!userId) return [];
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: keyBySharetribeUserPrefix(userId),
      MaxKeys: Math.min(Math.max(1, limit), 500),
    })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return items.filter(Boolean);
};

// XOLOLO 2026-12-11 — PR 8: tickets donde el consultor es assignedTo.
// Ordenados por createdAt desc (alias key lleva prefijo invertido).
const listTicketsByConsultantUserId = async (consultantUserId, { limit = 200 } = {}) => {
  if (!consultantUserId) return [];
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: BUCKET(),
      Prefix: keyByConsultantPrefix(consultantUserId),
      MaxKeys: Math.min(Math.max(1, limit), 500),
    })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return items.filter(Boolean);
};

module.exports = {
  createTicket,
  getTicketById,
  getTicketByToken,
  listOpenTickets,
  listTicketsByRequesterEmail,
  listTicketsByConsultantUserId,
  listTicketsByUserId,
  linkProspectsByEmail,
  linkProspectToSeller,
  deleteTicket,
  updateTicket,
  markTicketClosed,
  markTicketResolved,
};
