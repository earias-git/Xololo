// XOLOLO 2026-12-10 — Xololo CRM PR 2 endpoints admin para /ops/contact.
//
// Endpoints (todos gateados con adminAuth.requireOperator()):
//
//   GET  /api/admin/contact/open                 lista tickets abiertos
//   GET  /api/admin/contact/:id                  detalle de un ticket
//   POST /api/admin/contact/:id/close            cierra (reason opcional)
//
//   GET  /api/admin/consultants                  lista consultores
//   POST /api/admin/consultants/upsert           crea o actualiza
//                                                  Body: { userId, email,
//                                                    displayName, specialties,
//                                                    isActive, notes }
//   POST /api/admin/consultants/:userId/remove   borra el registro

const {
  getTicketById,
  listOpenTickets,
  markTicketClosed,
  markTicketResolved,
  updateTicket,
  linkProspectToSeller,
} = require('../api-util/contactStorage');
const {
  listConsultants,
  upsertConsultant,
  getConsultant,
  removeConsultant,
  CONSULTANT_ROLES,
  CONSULTANT_PERSONAS,
  CONSULTANT_PAY_MODES,
  CONSULTANT_STATUSES,
  CXL_SCOPE_TYPES,
} = require('../api-util/consultantsStorage');
// ADR-013 PR A — file legal del consultor (CSF, contrato, acta, etc.).
const {
  FILE_KINDS: CONSULTANT_FILE_KINDS,
  MAX_FILE_BYTES: CONSULTANT_FILE_MAX_BYTES,
  ALLOWED_CONTENT_TYPES: CONSULTANT_FILE_ALLOWED_TYPES,
  uploadConsultantFile,
  listConsultantFiles,
  deleteConsultantFile,
  getConsultantFileBlob,
} = require('../api-util/consultantFilesStorage');
const { sendConvertedNotification } = require('../api-util/opsConsultorEmail');
const {
  chooseConsultantForTicket,
  buildAssignedTo,
} = require('../api-util/contactAssignment');
const { sendConsultantAssignedEmail } = require('../api-util/contactEmail');
const {
  getAvailability,
  putAvailability,
} = require('../api-util/schedulerStorage');

// ---------------------------------------------------------------------
// Tickets
// ---------------------------------------------------------------------

const listOpen = async (req, res) => {
  try {
    const limit = Math.min(Math.max(1, Number(req.query.limit) || 100), 200);
    const continuationToken = req.query.cursor || undefined;
    const { items, nextContinuationToken } = await listOpenTickets({ limit, continuationToken });
    return res.json({
      ok: true,
      items,
      nextCursor: nextContinuationToken,
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.listOpen]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const getDetail = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });
    return res.json({ ok: true, ticket });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.getDetail]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// XOLOLO 2026-12-10 — PR 3: asignación manual o re-ejecución del motor.
// Body { consultantUserId: '...' } → asigna manualmente a ese user.
// Body { runAuto: true }            → re-ejecuta las reglas del motor.
const assignTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });

    const body = req.body || {};
    const consultantUserId = String(body.consultantUserId || '').trim();
    const runAuto = body.runAuto === true;

    let consultant = null;
    let reason = 'manual';
    if (consultantUserId) {
      consultant = await getConsultant(consultantUserId);
      if (!consultant) return res.status(400).json({ error: 'consultant_not_found' });
      reason = 'manual';
    } else if (runAuto) {
      const r = await chooseConsultantForTicket(ticket);
      consultant = r.consultant;
      reason = r.reason;
      if (!consultant) return res.status(200).json({ ok: true, assignedTo: null, reason });
    } else {
      return res.status(400).json({ error: 'consultantUserId_or_runAuto_required' });
    }

    const assignedTo = buildAssignedTo({ consultant, reason });
    ticket.assignedTo = assignedTo;
    if (ticket.status === 'open') ticket.status = 'in_progress';
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: assignedTo.assignedAt,
      by: req.operator?.email || 'ops',
      type: consultantUserId ? 'manual_assigned' : 'auto_assigned',
      note: `rule=${reason}`,
    });
    await updateTicket(ticket);

    // Email al consultor nuevo; no bloquea la respuesta si Resend falla.
    let email = { ok: false, sent: false };
    try {
      email = await sendConsultantAssignedEmail({ ticket, consultant });
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[admin-contact.assign email]', e?.message);
    }

    return res.json({ ok: true, ticket, assignedTo, reason, consultantEmail: !!email?.ok });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.assignTicket]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const closeTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });
    const reason = String(req.body?.reason || '').trim().slice(0, 500) || null;
    const by = req.operator?.email || 'ops';
    const updated = await markTicketClosed(ticket, { by, reason });
    return res.json({ ok: true, ticket: updated });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.closeTicket]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// XOLOLO 2026-12-15 — PR 16a: cerrar ticket con resolución + rating.
// Rating 1-5 estrellas del consultor sobre la interacción con el
// requester (sirve para pre-renovación: ratings altos = seller activo
// contento; bajos = risk). Notas internas opcionales. Idempotente — si
// ya estaba resuelto, sobreescribe el rating/notas y deja history.
const resolveTicket = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const ticket = await getTicketById(id);
    if (!ticket) return res.status(404).json({ error: 'not_found' });

    const rawRating = Number(req.body?.rating);
    const rating = Number.isFinite(rawRating) ? Math.round(rawRating) : null;
    if (rating === null || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'rating_invalid' });
    }
    const notes = String(req.body?.notes || '').trim().slice(0, 2000) || null;

    const by = req.operator?.email || 'ops';
    const now = new Date().toISOString();
    ticket.status = 'resolved';
    ticket.resolution = {
      rating,
      notes,
      resolvedAt: now,
      resolvedBy: by,
    };
    ticket.updatedAt = now;
    ticket.history = Array.isArray(ticket.history) ? ticket.history : [];
    ticket.history.push({
      at: now,
      by,
      type: 'resolved',
      note: `rating=${rating}${notes ? ` · ${notes.slice(0, 80)}` : ''}`,
    });
    const updated = await markTicketResolved(ticket, { by });
    return res.json({ ok: true, ticket: updated });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.resolveTicket]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// Consultores
// ---------------------------------------------------------------------

const list = async (req, res) => {
  try {
    const onlyActive = req.query.active === 'true';
    const items = await listConsultants({ onlyActive });
    items.sort((a, b) => String(a.displayName || a.email || '').localeCompare(b.displayName || b.email || ''));
    return res.json({ ok: true, items });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.list consultants]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const upsert = async (req, res) => {
  try {
    const body = req.body || {};
    const userId = String(body.userId || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    if (!email) return res.status(400).json({ error: 'email_required' });

    const displayName = String(body.displayName || '').trim().slice(0, 120);
    const notes = String(body.notes || '').trim().slice(0, 1000) || null;
    const isActive = body.isActive !== false; // default true
    // PR 5: validación simple de Calendly. Si viene vacío, el storage lo
    // normaliza a null. Si viene con otro host, también → null (silencioso).
    const calendlyUrl = body.calendlyUrl === undefined ? undefined : String(body.calendlyUrl || '').trim();

    // ADR-013 PR A — specialties llega solo cuando el UI explícitamente
    // la envía (ya no se resetea a [] cuando falta, ver fix en
    // consultantsStorage.upsertConsultant).
    const specialties = body.specialties
      ? {
          states: Array.isArray(body.specialties.states)
            ? body.specialties.states.map(s => String(s).trim()).filter(Boolean).slice(0, 32)
            : [],
          communities: Array.isArray(body.specialties.communities)
            ? body.specialties.communities.map(s => String(s).trim()).filter(Boolean).slice(0, 16)
            : [],
          topics: Array.isArray(body.specialties.topics)
            ? body.specialties.topics.map(s => String(s).trim()).filter(Boolean).slice(0, 16)
            : [],
        }
      : undefined;

    // ADR-013 PR A — datos fiscales y legales. Todos opcionales en el
    // upsert: si no vienen, storage conserva lo existente. Validación
    // de valores enumerados contra los sets expuestos por storage.
    const fiscal = {};
    if (body.tipoPersona !== undefined) fiscal.tipoPersona = body.tipoPersona;
    if (body.rfc !== undefined) fiscal.rfc = body.rfc;
    if (body.razonSocial !== undefined) fiscal.razonSocial = body.razonSocial;
    if (body.regimenFiscal !== undefined) fiscal.regimenFiscal = body.regimenFiscal;
    if (body.cpFiscal !== undefined) fiscal.cpFiscal = body.cpFiscal;
    if (body.estadoFiscal !== undefined) fiscal.estadoFiscal = body.estadoFiscal;
    if (body.municipioFiscal !== undefined) fiscal.municipioFiscal = body.municipioFiscal;
    if (body.modoPago !== undefined) {
      if (body.modoPago && !CONSULTANT_PAY_MODES.has(String(body.modoPago).toLowerCase())) {
        return res.status(400).json({ error: 'modoPago_invalid' });
      }
      fiscal.modoPago = body.modoPago;
    }

    // Operador: solo cuando el consultor es PM. Si viene null, lo
    // borramos; si viene objeto, lo normalizamos en storage.
    const operador = body.operador === undefined ? undefined : body.operador;

    // Rol y jerarquía (CX / CXL).
    let role;
    if (body.role !== undefined) {
      const r = String(body.role || '').toUpperCase();
      if (!CONSULTANT_ROLES.has(r)) return res.status(400).json({ error: 'role_invalid' });
      role = r;
    }
    const leaderScope = body.leaderScope === undefined ? undefined : body.leaderScope;
    if (leaderScope && leaderScope.type && !CXL_SCOPE_TYPES.has(leaderScope.type)) {
      return res.status(400).json({ error: 'leaderScope_type_invalid' });
    }
    const cxlUserId = body.cxlUserId === undefined ? undefined : body.cxlUserId;

    // Status + contrato.
    let status;
    if (body.status !== undefined) {
      const s = String(body.status || '').toLowerCase();
      if (!CONSULTANT_STATUSES.has(s)) return res.status(400).json({ error: 'status_invalid' });
      status = s;
    }
    const resignedReason =
      body.resignedReason === undefined ? undefined : body.resignedReason;
    const resignedAt = body.resignedAt === undefined ? undefined : body.resignedAt;
    const contratoFirmado =
      typeof body.contratoFirmado === 'boolean' ? body.contratoFirmado : undefined;
    const contratoFirmadoAt =
      body.contratoFirmadoAt === undefined ? undefined : body.contratoFirmadoAt;

    const saved = await upsertConsultant(
      {
        userId,
        email,
        displayName,
        calendlyUrl,
        notes,
        isActive,
        specialties,
        ...fiscal,
        operador,
        role,
        leaderScope,
        cxlUserId,
        status,
        resignedReason,
        resignedAt,
        contratoFirmado,
        contratoFirmadoAt,
      },
      { operatorEmail: req.operator?.email || null }
    );
    return res.json({ ok: true, consultant: saved });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.upsert consultant]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const remove = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const existing = await getConsultant(userId);
    if (!existing) return res.status(404).json({ error: 'not_found' });
    await removeConsultant(userId);
    return res.json({ ok: true });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.remove consultant]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// Link to seller (PR 9 — manual override)
// ---------------------------------------------------------------------

const linkUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id) return res.status(400).json({ error: 'id_required' });
    const sellerUserId = String(req.body?.userId || '').trim();
    if (!sellerUserId) return res.status(400).json({ error: 'userId_required' });
    const ticket = await linkProspectToSeller(id, sellerUserId, {
      by: req.operator?.email || 'ops',
      note: `manual_link userId=${sellerUserId}`,
    });

    // XOLOLO 2026-12-11 — PR 10: avísale al consultor asignado. Fire-and-forget.
    if (ticket.assignedTo?.userId) {
      try {
        const consultant = await getConsultant(ticket.assignedTo.userId);
        if (consultant?.email) {
          await sendConvertedNotification({ ticket, consultant, mode: 'manual_admin' });
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn('[admin-contact.linkUser.notify]', e?.message);
      }
    }

    return res.json({ ok: true, ticket });
  } catch (e) {
    if (e?.message === 'ticket_not_found') {
      return res.status(404).json({ error: 'not_found' });
    }
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.linkUser]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// Availability (PR 6 — scheduler Xololo)
// ---------------------------------------------------------------------

const getAvailabilityHandler = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const existing = await getAvailability(userId);
    return res.json({ ok: true, availability: existing || null });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.getAvailability]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const putAvailabilityHandler = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const existing = await getConsultant(userId);
    if (!existing) return res.status(404).json({ error: 'consultant_not_found' });
    const saved = await putAvailability(userId, req.body || {});
    return res.json({ ok: true, availability: saved });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.putAvailability]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// ---------------------------------------------------------------------
// ADR-013 PR A — File legal del consultor
// ---------------------------------------------------------------------

const listConsultantFilesHandler = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const items = await listConsultantFiles(userId);
    return res.json({ ok: true, items });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.consultant files list]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

const uploadConsultantFileHandler = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const kind = String(req.body?.kind || '').trim();
    const filename = String(req.body?.filename || '').trim();
    const contentType = String(req.body?.contentType || '').trim();
    const notes = req.body?.notes ? String(req.body.notes) : null;
    const base64 = String(req.body?.dataBase64 || '').trim();
    if (!base64) return res.status(400).json({ error: 'dataBase64_required' });
    if (!CONSULTANT_FILE_KINDS.has(kind))
      return res.status(400).json({ error: 'kind_invalid' });
    if (!CONSULTANT_FILE_ALLOWED_TYPES.has(contentType))
      return res.status(400).json({ error: 'content_type_invalid' });

    let buffer;
    try {
      buffer = Buffer.from(base64, 'base64');
    } catch (_) {
      return res.status(400).json({ error: 'base64_invalid' });
    }
    if (!buffer.length) return res.status(400).json({ error: 'empty_body' });
    if (buffer.length > CONSULTANT_FILE_MAX_BYTES)
      return res.status(413).json({ error: 'file_too_large' });

    const meta = await uploadConsultantFile({
      userId,
      kind,
      filename,
      contentType,
      buffer,
      notes,
      uploadedBy: req.operator?.email || null,
    });
    return res.json({ ok: true, file: meta });
  } catch (e) {
    const status = e?.http || 500;
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.consultant file upload]', e?.message);
    return res.status(status).json({ error: e?.message || 'server_error' });
  }
};

const deleteConsultantFileHandler = async (req, res) => {
  try {
    const { userId, fileId } = req.params;
    if (!userId || !fileId)
      return res.status(400).json({ error: 'userId_and_fileId_required' });
    const r = await deleteConsultantFile(userId, fileId);
    if (r.notFound) return res.status(404).json({ error: 'not_found' });
    return res.json({ ok: true });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.consultant file delete]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

// XOLOLO ADR-013 PR B.5 — admin ve "Mis comisiones" de cualquier consultor.
const {
  buildCommissionsPayload,
} = require('../api-util/consultantCommissionsEndpoint');

const getConsultantCommissions = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!userId) return res.status(400).json({ error: 'userId_required' });
    const payload = await buildCommissionsPayload(userId);
    return res.json({ ok: true, ...payload });
  } catch (e) {
    const status = e?.http || 500;
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.consultantCommissions]', e?.message);
    return res.status(status).json({ error: e?.message || 'server_error' });
  }
};

const downloadConsultantFileHandler = async (req, res) => {
  try {
    const { userId, fileId } = req.params;
    if (!userId || !fileId)
      return res.status(400).json({ error: 'userId_and_fileId_required' });
    const blob = await getConsultantFileBlob(userId, fileId);
    if (!blob) return res.status(404).json({ error: 'not_found' });
    res.setHeader('Content-Type', blob.contentType || 'application/octet-stream');
    // Attachment forzado — son documentos sensibles, no embed.
    const safeName = (blob.meta.filename || blob.meta.fileId).replace(/[^\w.\-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    blob.body.pipe(res);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[admin-contact.consultant file download]', e?.message);
    return res.status(500).json({ error: 'server_error' });
  }
};

module.exports = {
  listOpen,
  getDetail,
  closeTicket,
  resolveTicket,
  assignTicket,
  linkUser,
  consultants: {
    list,
    upsert,
    remove,
    commissions: getConsultantCommissions,
    files: {
      list: listConsultantFilesHandler,
      upload: uploadConsultantFileHandler,
      remove: deleteConsultantFileHandler,
      download: downloadConsultantFileHandler,
    },
  },
  availability: { get: getAvailabilityHandler, put: putAvailabilityHandler },
};
