// XOLOLO 2026-12-11 — Xololo CRM PR 8 — dashboard del consultor en OPS.
//
// Rutas (todas gateadas con adminAuth.requireOperator()). Internamente
// resolvemos el consultor cuyo email coincide con req.operator.email;
// si el operator no es consultor registrado → 403 consultant_not_found.
//
//   GET  /api/ops/consultor/me                         perfil + stats
//   PUT  /api/ops/consultor/me                         actualiza datos propios
//                                                      (hoy solo promoVideoUrl,
//                                                      calendlyUrl)
//   GET  /api/ops/consultor/tickets                    tickets asignados al
//                                                      consultor (inbound +
//                                                      outbound)
//   POST /api/ops/consultor/prospects                  crea ticket outbound
//   GET  /api/ops/consultor/prospects/:id              detalle de un ticket
//                                                      (gate: debe ser suyo)
//   POST /api/ops/consultor/prospects/:id/outreach     manda email outreach
//   GET  /api/ops/consultor/prospects/:id/wa-link      genera link wa.me
//                                                      pre-llenado
//   POST /api/ops/consultor/prospects/:id/note         agrega nota al history
//                                                      + opcional nextMeeting

const crypto = require('crypto');

const {
  createTicket,
  getTicketById,
  updateTicket,
  listTicketsByConsultantUserId,
  linkProspectToSeller,
} = require('../api-util/contactStorage');
const {
  findConsultantByEmail,
  upsertConsultant,
} = require('../api-util/consultantsStorage');
const { ROLES } = require('../api-util/operatorRoles');
const { buildAssignedTo } = require('../api-util/contactAssignment');
const { sendProspectOutreach } = require('../api-util/opsConsultorEmail');
const { getSellerActivity } = require('../api-util/sellerActivityStats');
const {
  getAvailability,
  putAvailability,
} = require('../api-util/schedulerStorage');
const {
  signState,
  verifyState,
  buildAuthorizeUrl,
  exchangeCodeForTokens,
  getUserInfo,
  revokeToken,
} = require('../api-util/googleOAuth');
const {
  putTokens,
  getTokens,
  deleteTokens,
  getConnectionInfo,
} = require('../api-util/googleTokenStorage');

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

const MARKETPLACE_ROOT_URL = (
  process.env.REACT_APP_MARKETPLACE_ROOT_URL || 'https://xololo.mx'
).replace(/\/$/, '');

const trim = (s, max) => String(s == null ? '' : s).trim().slice(0, max);
const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(s || '').trim());

// Resuelve el consultor actual a partir del operator logueado. Si no
// está registrado como consultor pero el operator tiene rol
// consultor_xololo, auto-crea un skeleton (sin especialidades) para
// que el consultor pueda usar su dashboard desde el primer login.
// El admin luego llena estados/comunidades/temas desde /ops/contact.
const resolveMyConsultant = async req => {
  const email = req.operator?.email;
  if (!email) throw { http: 401, error: 'not_authenticated' };
  let consultant = await findConsultantByEmail(email);
  if (consultant) return consultant;

  if (req.operator?.role === ROLES.CONSULTOR_XOLOLO) {
    try {
      consultant = await upsertConsultant(
        {
          userId: req.operator.id, // operator.id, no Sharetribe UUID
          email,
          displayName: req.operator.name || email,
          isActive: true,
          specialties: { states: [], communities: [], topics: [] },
        },
        { operatorEmail: email }
      );
      return consultant;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[ops-consultor.autoCreateConsultant]', e?.message);
    }
  }
  throw { http: 403, error: 'consultant_not_found' };
};

// Valida que un ticket pertenece al consultor actual.
const ensureOwned = (ticket, consultant) => {
  if (!ticket || !consultant) throw { http: 404, error: 'not_found' };
  if (ticket.assignedTo?.userId !== consultant.userId) {
    throw { http: 403, error: 'not_your_prospect' };
  }
};

const normalizeWhatsapp = raw => {
  const digits = String(raw || '').replace(/[^\d]/g, '').slice(0, 15);
  if (digits.length < 10) return null;
  return digits;
};

const normalizeHttpUrl = raw => {
  const v = String(raw || '').trim();
  if (!v) return null;
  if (!/^https?:\/\//i.test(v)) return null;
  return v.slice(0, 500);
};

const genId = () => crypto.randomUUID();
const genToken = () => crypto.randomBytes(16).toString('base64url');

// ---------------------------------------------------------------------
// GET /api/ops/consultor/me
// ---------------------------------------------------------------------

// XOLOLO 2026-12-11 — PR 11: timestamp del último evento del ticket.
// Si no hay history, usamos updatedAt / createdAt como fallback.
const lastActivityAt = ticket => {
  const hist = Array.isArray(ticket.history) ? ticket.history : [];
  const lastHist = hist.length ? hist[hist.length - 1]?.at : null;
  return lastHist || ticket.updatedAt || ticket.createdAt || null;
};

const STALE_DAYS = 14;
const MS_PER_DAY = 86400000;

const computeStats = tickets => {
  const now = Date.now();
  const monthStart = new Date();
  monthStart.setHours(0, 0, 0, 0);
  monthStart.setDate(1);
  const monthStartMs = monthStart.getTime();

  const open = tickets.filter(t => t.status === 'open' || t.status === 'in_progress');
  const converted = tickets.filter(t => t.convertedToSellerId);
  const scheduled = tickets.filter(t => t.booking?.status === 'confirmed');

  const createdThisMonth = tickets.filter(t => {
    const t0 = new Date(t.createdAt || 0).getTime();
    return t0 >= monthStartMs;
  }).length;

  const total = tickets.length;
  const conversionRatePct = total ? Math.round((converted.length / total) * 100) : 0;

  const daysArr = converted
    .map(t => {
      const a = new Date(t.createdAt || 0).getTime();
      const b = new Date(t.convertedAt || 0).getTime();
      return a && b && b > a ? (b - a) / MS_PER_DAY : null;
    })
    .filter(d => d != null && Number.isFinite(d));
  const avgDaysToConvert = daysArr.length
    ? Math.round((daysArr.reduce((s, x) => s + x, 0) / daysArr.length) * 10) / 10
    : null;

  const staleCount = open.filter(t => {
    if (t.convertedToSellerId) return false;
    const la = lastActivityAt(t);
    if (!la) return true;
    return (now - new Date(la).getTime()) / MS_PER_DAY > STALE_DAYS;
  }).length;

  return {
    total,
    open: open.length,
    scheduled: scheduled.length,
    converted: converted.length,
    createdThisMonth,
    conversionRatePct,
    avgDaysToConvert,
    staleCount,
    staleThresholdDays: STALE_DAYS,
  };
};

const getMe = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const tickets = await listTicketsByConsultantUserId(consultant.userId);
    return res.json({
      ok: true,
      consultant,
      stats: computeStats(tickets),
    });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.getMe]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// PUT /api/ops/consultor/me
// ---------------------------------------------------------------------

const updateMe = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const patch = {};
    if (req.body?.promoVideoUrl !== undefined) patch.promoVideoUrl = req.body.promoVideoUrl;
    if (req.body?.calendlyUrl !== undefined) patch.calendlyUrl = req.body.calendlyUrl;
    if (!Object.keys(patch).length) return res.json({ ok: true, consultant });
    const saved = await upsertConsultant(
      { userId: consultant.userId, email: consultant.email, ...patch },
      { operatorEmail: req.operator?.email || null }
    );
    return res.json({ ok: true, consultant: saved });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.updateMe]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/ops/consultor/tickets
// ---------------------------------------------------------------------

const listMyTickets = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const tickets = await listTicketsByConsultantUserId(consultant.userId);
    // PR 11: adjunta lastActivityAt computado para que el cliente
    // filtre "pendientes" sin re-escanear history.
    const enriched = tickets.map(t => ({
      ...t,
      lastActivityAt: lastActivityAt(t),
    }));
    enriched.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return res.json({ ok: true, items: enriched, staleThresholdDays: STALE_DAYS });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.listMyTickets]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/ops/consultor/prospects/:id
// ---------------------------------------------------------------------

const getProspect = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const ticket = await getTicketById(req.params.id);
    ensureOwned(ticket, consultant);
    return res.json({ ok: true, ticket });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.getProspect]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// POST /api/ops/consultor/prospects
// ---------------------------------------------------------------------

const createProspect = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const b = req.body || {};
    const name = trim(b.name, 120);
    const email = trim(b.email, 160).toLowerCase();
    const phone = trim(b.phone, 40);
    const whatsapp = normalizeWhatsapp(b.whatsapp);
    const businessName = trim(b.businessName, 160);
    const topic = trim(b.topic, 40) || 'publicar_producto';
    const message = trim(b.message, 4000) || 'Prospecto registrado por el consultor desde /ops/consultor.';

    if (!name) return res.status(400).json({ error: 'name_required' });
    if (!email && !whatsapp && !phone) {
      return res.status(400).json({ error: 'at_least_one_contact_required' });
    }
    if (email && !isEmail(email)) return res.status(400).json({ error: 'email_invalid' });

    const now = new Date().toISOString();
    const assignedTo = buildAssignedTo({ consultant, reason: 'self_registered' });

    const ticket = {
      id: genId(),
      token: genToken(),
      source: 'consultant_outbound',
      status: 'in_progress',
      createdBy: {
        userId: consultant.userId,
        email: consultant.email,
        displayName: consultant.displayName || null,
      },
      requester: {
        name,
        email: email || null,
        phone: phone || null,
        whatsapp: whatsapp || null,
        businessName: businessName || null,
        userId: null,
      },
      context: {
        state: null,
        topic,
        communityHint: null,
        wantsConsultant: true, // outbound: implícito
      },
      message,
      assignedTo,
      academyVideoSent: null,
      nextMeeting: null,
      convertedToSellerId: null,
      history: [
        {
          at: now,
          by: 'consultant',
          type: 'created_outbound',
          note: `by=${consultant.email}`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    await createTicket(ticket);
    return res.status(201).json({ ok: true, ticket });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.createProspect]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// POST /api/ops/consultor/prospects/:id/outreach
// ---------------------------------------------------------------------

const sendOutreach = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const ticket = await getTicketById(req.params.id);
    ensureOwned(ticket, consultant);
    if (!ticket.requester?.email) {
      return res.status(400).json({ error: 'no_email' });
    }

    const personalMessage = trim(req.body?.personalMessage, 2000) || null;
    const videoUrl = normalizeHttpUrl(req.body?.videoUrl) || consultant.promoVideoUrl || null;
    const includeAcademy = req.body?.includeAcademy !== false;
    const includeScheduler = req.body?.includeScheduler !== false;

    const schedulerUrl = includeScheduler
      ? `${MARKETPLACE_ROOT_URL}/contacto/agendar/${encodeURIComponent(ticket.token)}`
      : null;

    const result = await sendProspectOutreach({
      ticket,
      consultant,
      personalMessage,
      videoUrl,
      includeAcademy,
      schedulerUrl,
    });

    const now = new Date().toISOString();
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: now,
      by: 'consultant',
      type: 'outreach_email_sent',
      note: `academy=${includeAcademy ? '1' : '0'} scheduler=${includeScheduler ? '1' : '0'} video=${
        videoUrl ? '1' : '0'
      }`,
    });
    try {
      await updateTicket(ticket);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[ops-consultor.sendOutreach updateTicket]', e?.message);
    }

    return res.json({ ok: true, email: result });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.sendOutreach]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/ops/consultor/prospects/:id/wa-link
// ---------------------------------------------------------------------

const getWaLink = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const ticket = await getTicketById(req.params.id);
    ensureOwned(ticket, consultant);
    const wa = ticket.requester?.whatsapp || normalizeWhatsapp(ticket.requester?.phone);
    if (!wa) return res.status(400).json({ error: 'no_whatsapp' });

    const first = (ticket.requester?.name || '').split(/\s+/)[0] || '';
    const schedulerUrl = `${MARKETPLACE_ROOT_URL}/contacto/agendar/${encodeURIComponent(
      ticket.token
    )}`;
    const presetMessage = trim(req.query?.message, 800) || (
      `Hola ${first ? first + ', ' : ''}te escribe ${consultant.displayName ||
        'Xololo'}. Te quería compartir Xololo: marketplace mexicano para que vendas tus productos. Si gustas platicamos por videollamada, elige horario aquí: ${schedulerUrl}`
    );
    const url = `https://wa.me/${wa}?text=${encodeURIComponent(presetMessage)}`;
    return res.json({ ok: true, url, preview: presetMessage });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.getWaLink]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// POST /api/ops/consultor/prospects/:id/note
// ---------------------------------------------------------------------

const addNote = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const ticket = await getTicketById(req.params.id);
    ensureOwned(ticket, consultant);

    const note = trim(req.body?.note, 2000);
    const nextMeetingBody = req.body?.nextMeeting;
    if (!note && !nextMeetingBody) {
      return res.status(400).json({ error: 'empty' });
    }

    const now = new Date().toISOString();
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];

    if (note) {
      ticket.history.push({
        at: now,
        by: 'consultant',
        type: 'note',
        note,
      });
    }

    if (nextMeetingBody && typeof nextMeetingBody === 'object') {
      const mode = nextMeetingBody.mode === 'virtual' ? 'virtual' : 'in_person';
      const when = trim(nextMeetingBody.when, 80) || null;
      const location = trim(nextMeetingBody.location, 300) || null;
      ticket.nextMeeting = { mode, when, location, setAt: now };
      ticket.history.push({
        at: now,
        by: 'consultant',
        type: 'next_meeting_set',
        note: `${mode} · ${when || '-'} · ${location || '-'}`,
      });
    }

    await updateTicket(ticket);
    return res.json({ ok: true, ticket });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.addNote]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// GET /api/ops/consultor/sellers-activity (PR 13)
// ---------------------------------------------------------------------
//
// Devuelve la actividad de todos los sellers convertidos del consultor.
// Shape: { items: [{ sellerUserId, ticket: {id, folio, requester}, activity }] }
// Donde activity = { activeListings, ordersTotal, ordersMTD,
//                    gmvLifetimeCents, gmvMTDCents, lastSaleAt }

const listSellersActivity = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const tickets = await listTicketsByConsultantUserId(consultant.userId);
    const converted = tickets.filter(t => t.convertedToSellerId);
    if (!converted.length) return res.json({ ok: true, items: [], totals: null });

    const items = await Promise.all(
      converted.map(async ticket => {
        const sellerUserId = ticket.convertedToSellerId;
        const activity = await getSellerActivity(sellerUserId).catch(() => null);
        return {
          sellerUserId,
          ticket: {
            id: ticket.id,
            folio: (ticket.id || '').slice(0, 8).toUpperCase(),
            requester: ticket.requester || null,
            convertedAt: ticket.convertedAt || null,
            createdAt: ticket.createdAt || null,
          },
          activity: activity || null,
        };
      })
    );

    // Totales
    const totals = items.reduce(
      (acc, it) => {
        const a = it.activity;
        if (!a) return acc;
        acc.activeListings += a.activeListings || 0;
        acc.ordersTotal += a.ordersTotal || 0;
        acc.ordersMTD += a.ordersMTD || 0;
        acc.gmvLifetimeCents += a.gmvLifetimeCents || 0;
        acc.gmvMTDCents += a.gmvMTDCents || 0;
        return acc;
      },
      {
        activeListings: 0,
        ordersTotal: 0,
        ordersMTD: 0,
        gmvLifetimeCents: 0,
        gmvMTDCents: 0,
      }
    );

    return res.json({ ok: true, items, totals });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.listSellersActivity]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// POST /api/ops/consultor/prospects/:id/link-user
// ---------------------------------------------------------------------

const linkUser = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const ticket = await getTicketById(req.params.id);
    ensureOwned(ticket, consultant);
    const sellerUserId = String(req.body?.userId || '').trim();
    if (!sellerUserId) return res.status(400).json({ error: 'userId_required' });
    const updated = await linkProspectToSeller(ticket.id, sellerUserId, {
      by: `consultant:${consultant.email}`,
      note: `manual_link userId=${sellerUserId}`,
    });
    return res.json({ ok: true, ticket: updated });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    if (e?.message === 'ticket_not_found') {
      return res.status(404).json({ error: 'not_found' });
    }
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.linkUser]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// XOLOLO 2026-12-14 — availability del consultor loggeado (self-service).
// Reusa schedulerStorage pero con consultant.userId tomado del operator
// autenticado, no de :userId en la URL (eso es admin flow).
const getMyAvailability = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const existing = await getAvailability(consultant.userId);
    return res.json({ ok: true, availability: existing || null });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.getMyAvailability]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const putMyAvailability = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const saved = await putAvailability(consultant.userId, req.body || {});
    return res.json({ ok: true, availability: saved });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.putMyAvailability]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// Google Calendar + Meet OAuth (PR 15)
// ---------------------------------------------------------------------

const googleStatus = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const info = await getConnectionInfo(consultant.userId);
    return res.json({ ok: true, ...info });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.googleStatus]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const googleAuthorize = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const state = signState(consultant.userId);
    const url = buildAuthorizeUrl(state);
    return res.redirect(url);
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.googleAuthorize]', e?.message);
    return res
      .status(500)
      .send('No pudimos iniciar la conexión con Google. Avisa al admin.');
  }
};

const googleCallback = async (req, res) => {
  const redirectBack = (qs = '') => res.redirect(`/ops/consultor${qs}`);
  try {
    const consultant = await resolveMyConsultant(req);
    const { code, state, error } = req.query || {};
    if (error) return redirectBack(`?google=error&reason=${encodeURIComponent(error)}`);
    if (!code || !state) return redirectBack('?google=error&reason=missing_params');
    const verifiedUserId = verifyState(state);
    if (!verifiedUserId || verifiedUserId !== consultant.userId) {
      return redirectBack('?google=error&reason=invalid_state');
    }
    const tokens = await exchangeCodeForTokens(code);
    const info = await getUserInfo(tokens.access_token);
    const expiresAt = new Date(Date.now() + (tokens.expires_in || 3600) * 1000).toISOString();
    await putTokens(consultant.userId, {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt,
      email: info?.email || null,
    });
    return redirectBack('?google=connected');
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.googleCallback]', e?.message);
    return res.redirect(
      `/ops/consultor?google=error&reason=${encodeURIComponent('exchange_failed')}`
    );
  }
};

const googleDisconnect = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const existing = await getTokens(consultant.userId);
    if (existing?.refreshToken) {
      // mejor esfuerzo; si Google ya borró el token, no falla.
      await revokeToken(existing.refreshToken);
    }
    await deleteTokens(consultant.userId);
    return res.json({ ok: true });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.googleDisconnect]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// XOLOLO 2026-12-15 — PR 16b: cartera del consultor (sellers asignados
// explícitamente + sellers convertidos por él). Unión dedup por userId.
const {
  listSellersByConsultant,
  getAssignedConsultant,
} = require('../api-util/sellerConsultantAssignment');

// XOLOLO 2026-12-15 — PR 16c: clasificación de renovación.
//
// Oportunidad de pre-renovación =
//   - subscription.currentPeriodEnd en <= 30 días, y
//   - sin ticket resuelto/en curso en los últimos 30 días
//
// Rangos del badge:
//   past_due        → status === 'past_due'  (ventana de gracia; URGENTE)
//   expired         → currentPeriodEnd pasó y status ∈ {canceled, incomplete}
//   due_soon        → vence en 0–14 días
//   upcoming        → vence en 15–30 días
//   healthy         → vence en >30 días o sin plan activo
const MS_DAY = 24 * 60 * 60 * 1000;

const classifyRenewal = ({ snapshot, lastTicketAt }) => {
  const sub = snapshot?.subscription || null;
  const status = sub?.status || null;
  const end = sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd).getTime() : null;
  const now = Date.now();
  let band = 'healthy';
  let daysToRenewal = null;
  if (status === 'past_due') band = 'past_due';
  else if (end != null) {
    daysToRenewal = Math.round((end - now) / MS_DAY);
    if (daysToRenewal < 0 && (status === 'canceled' || status === 'incomplete'))
      band = 'expired';
    else if (daysToRenewal < 0) band = 'past_due';
    else if (daysToRenewal <= 14) band = 'due_soon';
    else if (daysToRenewal <= 30) band = 'upcoming';
  }
  const daysSinceLastTicket = lastTicketAt
    ? Math.round((now - new Date(lastTicketAt).getTime()) / MS_DAY)
    : null;

  // XOLOLO 2026-12-15 — PR 16c follow-up: etiquetas de oportunidad
  // transversales (no son renovación, son upsell/conversión):
  //
  //   casual_to_plan     — seller casual_reseller (SM ocasional).
  //                        Oportunidad: subirlo a plan Starter si
  //                        empieza a vender en volumen.
  //   monthly_to_annual  — seller con plan activo pagando mensual.
  //                        Oportunidad: convertir a anual (mejor retención
  //                        y descuento efectivo).
  //   starter_to_enterprise — seller Starter con suscripción activa.
  //                           Oportunidad: upgrade a Empresarial
  //                           (colaboradores + comisión menor).
  //
  // Un seller puede tener 0..N etiquetas; algunas aplican junto con el
  // badge de renovación.
  const opportunityTags = [];
  const activeSub = status === 'active' || status === 'trialing' || status === 'past_due';
  if (snapshot?.sellerMode === 'casual_reseller') {
    opportunityTags.push('casual_to_plan');
  }
  if (activeSub && sub?.plan === 'monthly') {
    opportunityTags.push('monthly_to_annual');
  }
  if (activeSub && sub?.tier === 'starter') {
    opportunityTags.push('starter_to_enterprise');
  }

  // isOpportunity queda como el signal "contactar YA" (incluye renovación
  // + cualquier upsell + falta de contacto reciente).
  const hasUpsellTag = opportunityTags.length > 0;
  const isOpportunity =
    (band !== 'healthy' || hasUpsellTag) &&
    (daysSinceLastTicket == null || daysSinceLastTicket > 30);

  return {
    band,
    daysToRenewal,
    daysSinceLastTicket,
    opportunityTags,
    isOpportunity,
  };
};

const listMyPortfolio = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const [explicit, tickets] = await Promise.all([
      listSellersByConsultant(consultant.userId),
      listTicketsByConsultantUserId(consultant.userId),
    ]);
    const bySellerUserId = new Map();
    // Fuente 1: asignación explícita (metadata del seller).
    for (const row of explicit) {
      if (!row?.sellerUserId) continue;
      bySellerUserId.set(row.sellerUserId, {
        sellerUserId: row.sellerUserId,
        source: ['explicit'],
        assignedAt: row.assignedAt || null,
        assignedBy: row.assignedBy || null,
        assignmentType: row.assignmentType || 'manual',
        snapshot: row.sellerSnapshot || null,
        lastTicketAt: null,
      });
    }
    // Fuente 2: tickets convertidos (convertedToSellerId).
    // Al mismo tiempo, calcula lastTicketAt para cualquier seller del
    // consultor (sin importar la fuente) con el ticket más reciente.
    for (const t of tickets) {
      const sid = t.convertedToSellerId || t.requester?.userId;
      if (!sid) continue;
      const prev = bySellerUserId.get(sid);
      const ticketAt = t.createdAt || null;
      if (prev) {
        if (t.convertedToSellerId && !prev.source.includes('converted')) {
          prev.source.push('converted');
        }
        if (ticketAt && (!prev.lastTicketAt || new Date(ticketAt) > new Date(prev.lastTicketAt))) {
          prev.lastTicketAt = ticketAt;
        }
      } else if (t.convertedToSellerId) {
        bySellerUserId.set(sid, {
          sellerUserId: sid,
          source: ['converted'],
          assignedAt: t.convertedAt || t.createdAt || null,
          assignedBy: 'auto_link',
          assignmentType: 'auto',
          snapshot: t.linkedSeller || null,
          lastTicketAt: ticketAt,
        });
      }
    }
    // Aplica clasificación de renovación a cada row.
    // XOLOLO 2026-12-15 — PR 16d fix: la fuente 'converted' (ticket con
    // convertedToSellerId) es una heurística — el super admin puede haber
    // re-asignado el seller a otro consultor desde entonces. Filtra los
    // 'converted-only' que NO tienen a este consultor como asignado
    // actual en metadata.xololoConsultant. Los 'explicit' NO se filtran
    // porque ya vienen del índice explícito.
    const rawItems = Array.from(bySellerUserId.values());
    const filtered = await Promise.all(
      rawItems.map(async row => {
        if (row.source.includes('explicit')) return row;
        // Convertido sin asignación explícita: verificar metadata
        // actual del seller en Sharetribe.
        try {
          const current = await getAssignedConsultant(row.sellerUserId);
          if (current?.userId && current.userId !== consultant.userId) {
            return null; // Fue re-asignado a otro consultor.
          }
        } catch (_) {
          // Si falla la lectura, mejor NO mostrar (fail-closed por privacidad).
          return null;
        }
        return row;
      })
    );
    const items = filtered
      .filter(Boolean)
      .map(row => {
        const renewal = classifyRenewal(row);
        return { ...row, renewal };
      })
      .sort((a, b) => new Date(b.assignedAt || 0) - new Date(a.assignedAt || 0));

    const opportunities = items.filter(r => r.renewal?.isOpportunity).length;
    const totalsByBand = items.reduce((acc, r) => {
      const b = r.renewal?.band || 'healthy';
      acc[b] = (acc[b] || 0) + 1;
      return acc;
    }, {});

    return res.json({
      ok: true,
      items,
      total: items.length,
      opportunities,
      totalsByBand,
    });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.listMyPortfolio]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// XOLOLO ADR-013 PR B.5 — "Mis comisiones" del consultor.
const { buildCommissionsPayload } = require('../api-util/consultantCommissionsEndpoint');

const getMyCommissions = async (req, res) => {
  try {
    const consultant = await resolveMyConsultant(req);
    const payload = await buildCommissionsPayload(consultant.userId);
    return res.json({ ok: true, ...payload });
  } catch (e) {
    if (e?.http) return res.status(e.http).json({ error: e.error || e.message });
    // eslint-disable-next-line no-console
    console.warn('[ops-consultor.getMyCommissions]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  getMe,
  updateMe,
  listMyTickets,
  getProspect,
  createProspect,
  sendOutreach,
  getWaLink,
  addNote,
  linkUser,
  listSellersActivity,
  listMyPortfolio,
  getMyAvailability,
  putMyAvailability,
  googleStatus,
  googleAuthorize,
  googleCallback,
  googleDisconnect,
  getMyCommissions,
};
