// XOLOLO 2026-12-11 — Xololo CRM PR 14 — soporte entrante del seller.
//
// Endpoints autenticados via Sharetribe SDK (cookie de sesión).
//
//   POST /api/support/submit        crea ticket soporte
//   GET  /api/support/my-tickets    lista los tickets del user
//
// Shape del ticket (igual al CRM, con source='seller_support' y
// requester.userId = user Sharetribe autenticado):
//
//   {
//     id, token, source: 'seller_support', status: 'in_progress',
//     requester: { name, email, phone, userId, businessName? },
//     context: { topic, state?, communityHint?, wantsConsultant: true },
//     message,
//     assignedTo,                     // vía motor stickiness_user → ...
//     academyVideoSent, nextMeeting, convertedToSellerId: userId,
//     history: [{ at, by: 'seller', type: 'support_opened' }],
//     createdAt, updatedAt,
//   }

const crypto = require('crypto');

const { getSdk } = require('../api-util/sdk');
const {
  createTicket,
  listTicketsByUserId,
  updateTicket,
} = require('../api-util/contactStorage');
const {
  chooseConsultantForTicket,
  buildAssignedTo,
} = require('../api-util/contactAssignment');
const {
  sendContactAck,
  sendContactOpsNotice,
  sendConsultantAssignedEmail,
  TOPIC_LABELS,
} = require('../api-util/contactEmail');

const trim = (s, max) => String(s == null ? '' : s).trim().slice(0, max);
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());

const genId = () => crypto.randomUUID();
const genToken = () => crypto.randomBytes(16).toString('base64url');

// Topics válidos para tickets de soporte seller. Reutilizamos el set
// del CRM pero filtramos los pre-venta que no aplican a sellers.
const SUPPORT_TOPICS = new Set([
  'publicar_producto',
  'configurar_tienda',
  'onboarding',
  'envios',
  'pagos',
  'comunidad_opf',
  'reportar_problema',
  'otro',
]);

const submit = async (req, res) => {
  try {
    const sdk = getSdk(req, res);
    const uResp = await sdk.currentUser.show().catch(() => null);
    const user = uResp?.data?.data;
    if (!user?.id?.uuid) {
      return res.status(401).json({ error: 'not_authenticated' });
    }
    const userId = user.id.uuid;
    const attrs = user.attributes || {};
    const profile = attrs.profile || {};
    const email = attrs.email;
    const displayName =
      [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
      email ||
      'Seller';

    const b = req.body || {};
    const topic = trim(b.topic, 40);
    const message = trim(b.message, 4000);
    if (!SUPPORT_TOPICS.has(topic)) return res.status(400).json({ error: 'topic_invalid' });
    if (!message || message.length < 5) return res.status(400).json({ error: 'message_too_short' });
    if (!email || !isEmail(email)) return res.status(400).json({ error: 'no_valid_email' });

    const businessName = trim(
      profile.publicData?.businessName ||
        profile.publicData?.storeName ||
        profile.displayName ||
        '',
      160
    );

    // XOLOLO 2026-12-21 — el form de soporte mantiene las "funciones
    // de ventas": el seller puede pedir que un consultor lo contacte
    // por llamada o videollamada. Whitelisteamos aquí (sin 'inperson').
    // El state, communityHint y phone opcional llegan del propio form.
    const ALLOWED_PREFS = new Set(['call', 'video']);
    const rawPrefs = Array.isArray(b.contactPreferences) ? b.contactPreferences : [];
    const contactPreferences = Array.from(
      new Set(rawPrefs.filter(p => typeof p === 'string' && ALLOWED_PREFS.has(p)))
    );

    const now = new Date().toISOString();
    const ticket = {
      id: genId(),
      token: genToken(),
      source: 'seller_support',
      status: 'in_progress',
      requester: {
        name: displayName,
        email,
        phone: trim(profile.protectedData?.phoneNumber || b.phone, 40) || null,
        whatsapp: null,
        businessName: businessName || null,
        userId,
      },
      context: {
        state: trim(b.state, 80) || null,
        topic,
        communityHint: trim(b.communityHint, 40) || null,
        wantsConsultant: true,
        contactPreferences,
      },
      message,
      assignedTo: null,
      academyVideoSent: null,
      nextMeeting: null,
      // Si el user ya es seller "capturado", auto-tagueamos el ticket
      // con su sellerId (viene del propio userId autenticado).
      convertedToSellerId: userId,
      convertedAt: now,
      history: [
        { at: now, by: 'seller', type: 'support_opened', note: `userId=${userId}` },
      ],
      createdAt: now,
      updatedAt: now,
    };

    // Asignación con stickiness por userId (regla 0 nueva).
    let assignmentResult = { consultant: null, reason: 'skipped' };
    try {
      assignmentResult = await chooseConsultantForTicket(ticket);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[support.submit assignment]', e?.message);
    }
    const assignedTo = buildAssignedTo(assignmentResult);
    if (assignedTo) {
      ticket.assignedTo = assignedTo;
      ticket.history.push({
        at: assignedTo.assignedAt,
        by: 'system',
        type: 'auto_assigned',
        note: `rule=${assignmentResult.reason}`,
      });
    }

    await createTicket(ticket);

    // Emails: ack al seller + aviso a ops + aviso al consultor asignado.
    const [ackRes, opsRes, consultantRes] = await Promise.all([
      sendContactAck({ ticket, academyVideo: null }).catch(e => ({ ok: false, reason: e?.message })),
      sendContactOpsNotice({ ticket }).catch(e => ({ ok: false, reason: e?.message })),
      assignedTo
        ? sendConsultantAssignedEmail({ ticket, consultant: assignmentResult.consultant }).catch(e => ({ ok: false, reason: e?.message }))
        : Promise.resolve({ ok: true, sent: false, mode: 'not_assigned' }),
    ]);

    return res.status(201).json({
      ok: true,
      id: ticket.id,
      folio: ticket.id.slice(0, 8).toUpperCase(),
      ackEmail: ackRes?.ok ?? false,
      opsEmail: opsRes?.ok ?? false,
      consultantEmail: consultantRes?.ok ?? false,
      assignedTo: assignedTo || null,
      assignmentReason: assignmentResult.reason,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[support.submit]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const myTickets = async (req, res) => {
  try {
    const sdk = getSdk(req, res);
    const uResp = await sdk.currentUser.show().catch(() => null);
    const user = uResp?.data?.data;
    if (!user?.id?.uuid) {
      return res.status(401).json({ error: 'not_authenticated' });
    }
    const userId = user.id.uuid;
    const tickets = await listTicketsByUserId(userId);
    // Filtramos tickets abiertos/cerrados; devolvemos shape mínimo
    // (no exponemos consultor's email o datos privados).
    const sanitized = tickets
      .map(t => ({
        id: t.id,
        folio: (t.id || '').slice(0, 8).toUpperCase(),
        source: t.source,
        status: t.status,
        topic: t.context?.topic || null,
        topicLabel: TOPIC_LABELS[t.context?.topic] || t.context?.topic || null,
        message: t.message,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        closedAt: t.closedAt || null,
        assignedTo: t.assignedTo
          ? { name: t.assignedTo.name || null } // solo nombre, sin email
          : null,
      }))
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return res.json({ ok: true, items: sanitized });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[support.myTickets]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  submit,
  myTickets,
  SUPPORT_TOPICS,
};
