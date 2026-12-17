// XOLOLO diag — reproduce qué consultor eligió el motor para el último
// ticket (o uno específico por id) y expone qué specialties tiene cada
// consultor activo. Útil para debuggear bugs de autoasignación.
//
// Uso (desde Render shell o local con .env apuntando a R2):
//   node scripts/diag-crm-assignment.js             # último ticket
//   node scripts/diag-crm-assignment.js <ticketId>  # ticket específico

require('dotenv').config();

const {
  listConsultants,
} = require('../server/api-util/consultantsStorage');
const {
  listOpenTickets,
  getTicketById,
} = require('../server/api-util/contactStorage');
const {
  chooseConsultantForTicket,
} = require('../server/api-util/contactAssignment');

const main = async () => {
  const explicitId = process.argv[2];

  // --- 1. Dump de consultores activos ---
  const active = await listConsultants({ onlyActive: true });
  console.log('\n=== CONSULTORES ACTIVOS ===');
  if (!active.length) {
    console.log('(ninguno)');
  }
  active.forEach(c => {
    console.log(`\n• ${c.displayName || c.email} (${c.email})`);
    console.log(`  userId: ${c.userId}`);
    console.log(`  isActive: ${c.isActive}`);
    console.log(`  calendlyUrl: ${c.calendlyUrl || '(null)'}`);
    console.log(`  states:      ${JSON.stringify(c.specialties?.states || [])}`);
    console.log(`  communities: ${JSON.stringify(c.specialties?.communities || [])}`);
    console.log(`  topics:      ${JSON.stringify(c.specialties?.topics || [])}`);
  });

  // --- 2. Fallback env ---
  console.log(
    `\nFALLBACK_CONSULTANT_USER_ID = ${process.env.FALLBACK_CONSULTANT_USER_ID || '(unset)'}`
  );

  // --- 3. Ticket objetivo ---
  let ticket;
  if (explicitId) {
    ticket = await getTicketById(explicitId);
    if (!ticket) {
      console.error(`\nTicket ${explicitId} no encontrado.`);
      process.exit(1);
    }
  } else {
    // Último ticket abierto (listOpenTickets devuelve orden desc por createdAt).
    const { items } = await listOpenTickets({ limit: 1 });
    ticket = items[0];
    if (!ticket) {
      console.error('\nNo hay tickets abiertos en el storage.');
      process.exit(1);
    }
  }

  console.log('\n=== TICKET ===');
  console.log(`id:              ${ticket.id}`);
  console.log(`createdAt:       ${ticket.createdAt}`);
  console.log(`requester.email: ${ticket.requester?.email}`);
  console.log(`requester.name:  ${ticket.requester?.name}`);
  console.log(`requester.userId:${ticket.requester?.userId || '(null)'}`);
  console.log(`context.state:   ${JSON.stringify(ticket.context?.state)}`);
  console.log(`context.topic:   ${JSON.stringify(ticket.context?.topic)}`);
  console.log(`context.community:${JSON.stringify(ticket.context?.communityHint)}`);
  console.log(`assignedTo:      ${ticket.assignedTo?.name || '(null)'} → ${ticket.assignedTo?.reason || '-'}`);
  console.log(`linkedSeller:    ${ticket.linkedSeller?.userId || '(null)'}`);

  // --- 4. Re-ejecuta el motor con el mismo pool y ve qué elige ahora ---
  console.log('\n=== SIMULACIÓN DEL MOTOR ===');
  const result = await chooseConsultantForTicket(ticket);
  if (result.consultant) {
    console.log(
      `Motor eligiría: ${result.consultant.displayName || result.consultant.email}`
    );
    console.log(`Razón: ${result.reason}`);
  } else {
    console.log(`Motor NO encuentra match (reason=${result.reason}).`);
  }

  // --- 5. Diagnóstico por regla ---
  console.log('\n=== MATCH POR REGLA ===');
  const stateLc = String(ticket.context?.state || '').trim();
  const topicLc = String(ticket.context?.topic || '').trim();
  const commLc = String(ticket.context?.communityHint || '').trim().toLowerCase();

  const byState = active.filter(c =>
    Array.isArray(c.specialties?.states) && c.specialties.states.includes(stateLc)
  );
  const byTopic = active.filter(c =>
    Array.isArray(c.specialties?.topics) && c.specialties.topics.includes(topicLc)
  );
  const byCommunity = active.filter(c =>
    Array.isArray(c.specialties?.communities) &&
    c.specialties.communities.some(v => String(v).toLowerCase() === commLc)
  );

  console.log(`byState (${stateLc || '-'}):      ${byState.map(c => c.displayName || c.email).join(', ') || '(ninguno)'}`);
  console.log(`byTopic (${topicLc || '-'}):      ${byTopic.map(c => c.displayName || c.email).join(', ') || '(ninguno)'}`);
  console.log(`byCommunity (${commLc || '-'}): ${byCommunity.map(c => c.displayName || c.email).join(', ') || '(ninguno)'}`);
};

main().catch(e => {
  console.error(e);
  process.exit(1);
});
