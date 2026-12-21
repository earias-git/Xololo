// XOLOLO 2026-12-10 — Xololo CRM PR 1 endpoints de contacto.
//
// Endpoints:
//   POST  /api/contact/submit          público, crea un ticket
//
// Schema del ticket (v1):
//   {
//     id, token, source: 'web_form',
//     status: 'open',
//     requester: { name, email, phone?, userId? },
//     context:   { state, communityHint?, topic },
//     message,
//     assignedTo: null,                 ← PR 3 lo llena
//     academyVideoSent: null,           ← PR 4 lo llena
//     history: [{ at, by: 'system', type: 'created' }],
//     createdAt, updatedAt,
//   }
//
// Sin asignación en PR 1 — el ticket cae en cola abierta y se dispara
// email al interesado (acuse) + email a earias@jmtconsultores.mx (lead).

const crypto = require('crypto');

const { createTicket, updateTicket } = require('../api-util/contactStorage');
const {
  sendContactAck,
  sendContactOpsNotice,
  sendConsultantAssignedEmail,
  TOPIC_LABELS,
} = require('../api-util/contactEmail');
const {
  chooseConsultantForTicket,
  buildAssignedTo,
} = require('../api-util/contactAssignment');
const { getVideoForTopic } = require('../api-util/academyVideos');
const { lookupSellerByEmail } = require('../api-util/contactSellerLookup');

// Estados mexicanos. El form del cliente debe mandar uno de estos
// (o vacío). El objetivo es que PR 3 los pueda usar para enrutar.
const MX_STATES = new Set([
  'Aguascalientes',
  'Baja California',
  'Baja California Sur',
  'Campeche',
  'Chiapas',
  'Chihuahua',
  'Ciudad de México',
  'Coahuila',
  'Colima',
  'Durango',
  'Estado de México',
  'Guanajuato',
  'Guerrero',
  'Hidalgo',
  'Jalisco',
  'Michoacán',
  'Morelos',
  'Nayarit',
  'Nuevo León',
  'Oaxaca',
  'Puebla',
  'Querétaro',
  'Quintana Roo',
  'San Luis Potosí',
  'Sinaloa',
  'Sonora',
  'Tabasco',
  'Tamaulipas',
  'Tlaxcala',
  'Veracruz',
  'Yucatán',
  'Zacatecas',
]);

const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());

const trim = (s, max) => String(s == null ? '' : s).trim().slice(0, max);

const sanitizeInput = body => {
  const name = trim(body?.name, 120);
  const email = trim(body?.email, 160).toLowerCase();
  const phone = trim(body?.phone, 40);
  const state = trim(body?.state, 80);
  const topic = trim(body?.topic, 40);
  const message = trim(body?.message, 4000);
  const communityHint = trim(body?.communityHint, 40);
  // PR 5: checkbox pre-venta. true solo si el prospecto lo marcó en el
  // form; el gate de "¿aplica?" (topic seller-prospect) corre aparte.
  const wantsConsultant = body?.wantsConsultant === true;
  // XOLOLO 2026-12-14 → 2026-12-21: modalidades elegidas por el
  // prospecto. Array whitelisted: call, video. Si viene cualquier otra
  // (p.ej. 'inperson', que se eliminó porque la cita presencial se
  // acuerda tras el primer contacto con el consultor) se ignora
  // silenciosamente. wantsConsultant queda true si hay al menos una
  // pref (el cliente ya lo manda así, pero re-derivamos por si acaso).
  const ALLOWED_PREFS = new Set(['call', 'video']);
  const rawPrefs = Array.isArray(body?.contactPreferences) ? body.contactPreferences : [];
  const contactPreferences = Array.from(
    new Set(rawPrefs.filter(p => typeof p === 'string' && ALLOWED_PREFS.has(p)))
  );
  return {
    name,
    email,
    phone,
    state,
    topic,
    message,
    communityHint,
    wantsConsultant: wantsConsultant || contactPreferences.length > 0,
    contactPreferences,
  };
};

// XOLOLO 2026-12-14 — teléfono requerido. Aceptamos "+52 10digits" o
// simplemente 10 dígitos; cualquier otro formato se rechaza.
const PHONE_MX_RE = /^(\+52\s?)?\d{10}$/;

const validate = input => {
  if (!input.name) return 'name_required';
  if (!input.email) return 'email_required';
  if (!isEmail(input.email)) return 'email_invalid';
  if (!input.phone) return 'phone_required';
  if (!PHONE_MX_RE.test(String(input.phone).replace(/\s+/g, ' ').trim()))
    return 'phone_invalid';
  if (!input.message || input.message.length < 5) return 'message_too_short';
  if (input.state && !MX_STATES.has(input.state)) return 'state_invalid';
  if (input.topic && !TOPIC_LABELS[input.topic]) return 'topic_invalid';
  return null;
};

const genId = () => crypto.randomUUID();
const genToken = () => crypto.randomBytes(16).toString('base64url');

const submit = async (req, res) => {
  try {
    const input = sanitizeInput(req.body || {});
    const err = validate(input);
    if (err) return res.status(400).json({ error: err });

    const now = new Date().toISOString();
    // XOLOLO 2026-12-15 — PR 16a: si el email matchea con un seller existente
    // en Sharetribe, snapshotamos y vinculamos el ticket a su userId para
    // que aparezca indexado en by-sharetribe-user y el OPS vea el badge
    // SELLER. Falla soft — si la lookup revienta, seguimos sin vincular.
    const sellerSnapshot = await lookupSellerByEmail(input.email);
    const ticket = {
      id: genId(),
      token: genToken(),
      source: 'web_form',
      status: 'open',
      requester: {
        name: input.name,
        email: input.email,
        phone: input.phone || null,
        userId: sellerSnapshot?.userId || null,
      },
      linkedSeller: sellerSnapshot || null,
      context: {
        state: input.state || null,
        topic: input.topic || 'otro',
        communityHint: input.communityHint || null,
        wantsConsultant: input.wantsConsultant,
        contactPreferences: input.contactPreferences || [],
      },
      message: input.message,
      assignedTo: null,
      academyVideoSent: null,
      history: [{ at: now, by: 'system', type: 'created' }],
      createdAt: now,
      updatedAt: now,
    };

    await createTicket(ticket);

    // XOLOLO 2026-12-10 — PR 3: intenta asignar automáticamente. Si hay
    // match, reescribe el ticket con assignedTo + evento 'auto_assigned'
    // y dispara email al consultor. Si falla, no rompemos el flujo del
    // user: queda sin asignar y OPS lo ve en /ops/contact.
    let assignmentResult = { consultant: null, reason: 'skipped' };
    try {
      assignmentResult = await chooseConsultantForTicket(ticket);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[contact.submit assignment]', e?.message);
    }
    const assignedTo = buildAssignedTo(assignmentResult);
    if (assignedTo) {
      ticket.assignedTo = assignedTo;
      ticket.status = 'in_progress';
      ticket.history.push({
        at: assignedTo.assignedAt,
        by: 'system',
        type: 'auto_assigned',
        note: `rule=${assignmentResult.reason}`,
      });
    }

    // XOLOLO 2026-12-11 — PR 4: recurso de Xololo Academy por tema. Si el
    // mapping tiene un recurso para este topic, lo mandamos en el ack y
    // lo persistimos en el ticket para que OPS vea qué video se envió.
    let academyVideo = null;
    try {
      academyVideo = getVideoForTopic(ticket.context?.topic);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[contact.submit academyVideo]', e?.message);
    }
    if (academyVideo) {
      ticket.academyVideoSent = {
        slug: academyVideo.slug,
        title: academyVideo.title,
        videoUrl: academyVideo.videoUrl,
        sentAt: new Date().toISOString(),
      };
      ticket.history.push({
        at: ticket.academyVideoSent.sentAt,
        by: 'system',
        type: 'academy_video_queued',
        note: `slug=${academyVideo.slug}`,
      });
    }

    // Persiste el ticket con assignedTo + academyVideoSent si cambió algo.
    if (assignedTo || academyVideo) {
      try {
        await updateTicket(ticket);
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[contact.submit updateTicket]', e?.message);
      }
    }

    // Emails en paralelo; si alguno falla no rompemos el flujo.
    // PR 5: el ack decide internamente si incluye bloque Calendly a
    // partir de wantsConsultant + topic seller-prospect + calendlyUrl.
    const [ackResult, opsResult, consultantResult] = await Promise.all([
      sendContactAck({ ticket, academyVideo }).catch(e => ({ ok: false, reason: e?.message })),
      sendContactOpsNotice({ ticket }).catch(e => ({ ok: false, reason: e?.message })),
      assignedTo
        ? sendConsultantAssignedEmail({
            ticket,
            consultant: assignmentResult.consultant,
          }).catch(e => ({ ok: false, reason: e?.message }))
        : Promise.resolve({ ok: true, sent: false, mode: 'not_assigned' }),
    ]);

    return res.status(201).json({
      ok: true,
      id: ticket.id,
      folio: ticket.id.slice(0, 8).toUpperCase(),
      ackEmail: ackResult?.ok ?? false,
      opsEmail: opsResult?.ok ?? false,
      assignedTo: assignedTo || null,
      assignmentReason: assignmentResult.reason,
      consultantEmail: consultantResult?.ok ?? false,
      academyVideoSent: ticket.academyVideoSent || null,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[contact.submit]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  submit,
};
