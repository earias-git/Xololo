// XOLOLO 2026-12-11 — Xololo CRM PR 9 — claim-me.
//
// POST /api/crm/claim-me
//
// El cliente llama este endpoint después de que carga currentUser.
// El server verifica al user vía Sharetribe SDK (cookie de sesión) y
// usa el email VERIFICADO para buscar prospects en el CRM y marcarlos
// como convertidos a seller.
//
// Idempotente: si no hay prospects que matcheen, o ya están claimed,
// no hace nada.

const { getSdk } = require('../api-util/sdk');
const {
  linkProspectsByEmail,
  getTicketById,
} = require('../api-util/contactStorage');
const { getConsultant } = require('../api-util/consultantsStorage');
const { sendConvertedNotification } = require('../api-util/opsConsultorEmail');

const claimMe = async (req, res) => {
  try {
    const sdk = getSdk(req, res);
    const uResp = await sdk.currentUser.show().catch(() => null);
    const user = uResp?.data?.data;
    if (!user?.id?.uuid) {
      return res.status(401).json({ error: 'not_authenticated' });
    }
    const email = user.attributes?.email;
    const emailVerified = user.attributes?.emailVerified === true;
    if (!email) return res.status(400).json({ error: 'no_email' });

    // Solo hacemos el link si el email está verificado — así evitamos
    // que un atacante con un email no verificado reclame prospects de
    // alguien más. Si no está verificado, respondemos 200 con linked=0
    // para no exponer existencia de tickets.
    if (!emailVerified) {
      return res.json({ ok: true, linked: 0, reason: 'email_not_verified' });
    }

    const result = await linkProspectsByEmail(email, user.id.uuid, {
      by: 'system',
      note: `auto_link email=${email}`,
    });

    // XOLOLO 2026-12-11 — PR 10: por cada ticket linkeado, avísale a su
    // consultor asignado. Fire-and-forget; si falla alguno no abortamos.
    if (result.linked > 0) {
      await Promise.all(
        result.ids.map(async id => {
          try {
            const ticket = await getTicketById(id);
            if (!ticket?.assignedTo?.userId) return;
            const consultant = await getConsultant(ticket.assignedTo.userId);
            if (!consultant?.email) return;
            await sendConvertedNotification({ ticket, consultant, mode: 'auto' });
          } catch (e) {
            // eslint-disable-next-line no-console
            console.warn('[crm-claim.notify]', id, e?.message);
          }
        })
      );
    }

    return res.json({ ok: true, linked: result.linked });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[crm-claim.claimMe]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  claimMe,
};
