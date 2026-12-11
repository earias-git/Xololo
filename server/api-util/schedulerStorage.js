// XOLOLO 2026-12-11 — Xololo CRM PR 6 — storage del scheduler propio.
//
// Reemplaza la dependencia de Calendly. Los consultores configuran sus
// horarios recurrentes en Xololo; los prospectos reservan en
// /contacto/agendar/:token. Todo vive en R2.
//
// Dos tipos de registros:
//
//   scheduler/availability/{consultantUserId}.json   ← perfil semanal
//   scheduler/bookings/by-id/{bookingId}.json
//   scheduler/bookings/by-consultant/{consultantUserId}/{utcIso}.json
//                                                     ← alias para
//                                                       detección rápida
//                                                       de conflictos
//
// Shape del availability:
//   {
//     consultantUserId,
//     timezone: 'America/Mexico_City',
//     slotDurationMinutes: 30,       // 15 | 30 | 45 | 60
//     leadTimeMinutes: 120,          // no agendar en las próximas X minutos
//     windowDays: 14,                // cuántos días hacia adelante
//     weeklySlots: {
//       mon: [{ start: '09:00', end: '13:00' }, ...],
//       tue: [...],
//       ...
//       sun: [],
//     },
//     createdAt, updatedAt,
//   }
//
// Shape del booking:
//   {
//     id, ticketId, token (del ticket; permite re-validar),
//     consultantUserId, consultantEmail, consultantName,
//     prospect: { name, email, phone },
//     scheduledAtUtc: '2026-12-15T21:00:00.000Z',
//     durationMinutes, timezone,
//     meetingUrl,                     // Jitsi auto-link, mismo por booking
//     sequence,                       // incrementa en cada update (RFC 5545)
//     status: 'confirmed' | 'cancelled',
//     createdAt, updatedAt?,
//   }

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

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const emptyWeekly = () => ({
  sun: [],
  mon: [],
  tue: [],
  wed: [],
  thu: [],
  fri: [],
  sat: [],
});

// -------------------------------------------------------------------
// Availability
// -------------------------------------------------------------------

const keyAvailability = userId => `scheduler/availability/${userId}.json`;

const normalizeAvailability = (next = {}) => {
  const slotDurationMinutes = [15, 30, 45, 60].includes(Number(next.slotDurationMinutes))
    ? Number(next.slotDurationMinutes)
    : 30;
  const leadTimeMinutes = Math.max(0, Math.min(10080, Number(next.leadTimeMinutes) || 120));
  const windowDays = Math.max(1, Math.min(60, Number(next.windowDays) || 14));
  const timezone = String(next.timezone || 'America/Mexico_City').slice(0, 64);
  const weekly = emptyWeekly();
  const src = next.weeklySlots && typeof next.weeklySlots === 'object' ? next.weeklySlots : {};
  for (const day of DAYS) {
    const ranges = Array.isArray(src[day]) ? src[day] : [];
    weekly[day] = ranges
      .map(r => {
        const start = String(r?.start || '').match(/^([0-2]\d):([0-5]\d)$/);
        const end = String(r?.end || '').match(/^([0-2]\d):([0-5]\d)$/);
        if (!start || !end) return null;
        const sMin = Number(start[1]) * 60 + Number(start[2]);
        const eMin = Number(end[1]) * 60 + Number(end[2]);
        if (sMin >= eMin) return null;
        return { start: `${start[1]}:${start[2]}`, end: `${end[1]}:${end[2]}` };
      })
      .filter(Boolean);
  }
  return {
    timezone,
    slotDurationMinutes,
    leadTimeMinutes,
    windowDays,
    weeklySlots: weekly,
  };
};

const getAvailability = async consultantUserId => {
  if (!consultantUserId) return null;
  return getObjectJson(keyAvailability(consultantUserId));
};

const putAvailability = async (consultantUserId, raw) => {
  if (!consultantUserId) throw new Error('consultantUserId_required');
  const now = new Date().toISOString();
  const existing = (await getObjectJson(keyAvailability(consultantUserId))) || {};
  const normalized = normalizeAvailability(raw);
  const merged = {
    ...existing,
    consultantUserId,
    ...normalized,
    createdAt: existing.createdAt || now,
    updatedAt: now,
  };
  await putObject(keyAvailability(consultantUserId), merged);
  return merged;
};

const hasAnyAvailability = avail =>
  !!avail &&
  DAYS.some(d => Array.isArray(avail.weeklySlots?.[d]) && avail.weeklySlots[d].length > 0);

// -------------------------------------------------------------------
// Bookings
// -------------------------------------------------------------------

const keyBookingById = id => `scheduler/bookings/by-id/${id}.json`;
const keyBookingByConsultant = (uid, utcIso) =>
  `scheduler/bookings/by-consultant/${uid}/${utcIso.replace(/[:.]/g, '-')}.json`;

const genBookingId = () => 'bk_' + crypto.randomBytes(10).toString('base64url');

// XOLOLO 2026-12-11 — PR 7: cada booking lleva su propio room Jitsi.
// No requiere cuenta ni OAuth — jit.si crea la sala on-demand y permite
// hasta ~50 participantes en free. El id del booking garantiza que no
// colisione con otro.
const JITSI_HOST = (process.env.JITSI_HOST || 'meet.jit.si').replace(/^https?:\/\//, '');
const buildMeetingUrl = bookingId => `https://${JITSI_HOST}/xololo-${bookingId}`;

const createBooking = async booking => {
  const id = booking.id || genBookingId();
  const now = new Date().toISOString();
  const record = {
    ...booking,
    id,
    meetingUrl: booking.meetingUrl || buildMeetingUrl(id),
    sequence: Number.isFinite(booking.sequence) ? booking.sequence : 0,
    status: booking.status || 'confirmed',
    createdAt: booking.createdAt || now,
  };
  await putObject(keyBookingById(id), record);
  await putObject(
    keyBookingByConsultant(record.consultantUserId, record.scheduledAtUtc),
    record
  );
  return record;
};

// XOLOLO 2026-12-11 — PR 7: update de un booking existente (reschedule).
// Mueve el booking a otro slot: borra el alias viejo por consultor+time,
// crea el nuevo, y guarda el record por id con sequence++.
const updateBooking = async (bookingId, patch) => {
  const existing = await getObjectJson(keyBookingById(bookingId));
  if (!existing) throw new Error('booking_not_found');
  const now = new Date().toISOString();
  const nextSequence = (existing.sequence || 0) + 1;
  const merged = {
    ...existing,
    ...patch,
    id: existing.id,
    meetingUrl: existing.meetingUrl || patch.meetingUrl || buildMeetingUrl(existing.id),
    sequence: nextSequence,
    updatedAt: now,
  };
  await putObject(keyBookingById(merged.id), merged);
  // Si cambió el slot, mueve el alias por consultor.
  if (
    patch.scheduledAtUtc &&
    patch.scheduledAtUtc !== existing.scheduledAtUtc &&
    existing.status !== 'cancelled'
  ) {
    try {
      await deleteObject(
        keyBookingByConsultant(existing.consultantUserId, existing.scheduledAtUtc)
      );
    } catch (_) {
      // no existía; ok
    }
    await putObject(
      keyBookingByConsultant(merged.consultantUserId, merged.scheduledAtUtc),
      merged
    );
  } else if (existing.status !== 'cancelled') {
    // Actualiza el alias en el mismo slot (p.e. duration o status change).
    await putObject(
      keyBookingByConsultant(merged.consultantUserId, merged.scheduledAtUtc),
      merged
    );
  }
  return merged;
};

// XOLOLO 2026-12-11 — PR 7: cancela y libera el slot. Guarda el record
// con status='cancelled' pero borra el alias por consultor para que
// generateFreeSlots lo trate como libre de nuevo.
const cancelBooking = async bookingId => {
  const existing = await getObjectJson(keyBookingById(bookingId));
  if (!existing) throw new Error('booking_not_found');
  if (existing.status === 'cancelled') return existing;
  const now = new Date().toISOString();
  const nextSequence = (existing.sequence || 0) + 1;
  const cancelled = {
    ...existing,
    status: 'cancelled',
    sequence: nextSequence,
    cancelledAt: now,
    updatedAt: now,
  };
  await putObject(keyBookingById(cancelled.id), cancelled);
  try {
    await deleteObject(
      keyBookingByConsultant(existing.consultantUserId, existing.scheduledAtUtc)
    );
  } catch (_) {
    // no existía; ok
  }
  return cancelled;
};

const getBookingById = async id => getObjectJson(keyBookingById(id));

const hasBookingAt = async (consultantUserId, utcIso) => {
  if (!consultantUserId || !utcIso) return false;
  const existing = await getObjectJson(keyBookingByConsultant(consultantUserId, utcIso));
  return !!existing && existing.status !== 'cancelled';
};

const listBookingsByConsultantInRange = async (consultantUserId, fromUtcIso, toUtcIso) => {
  const client = getR2();
  if (!client) throw new Error('R2 no configurado');
  const prefix = `scheduler/bookings/by-consultant/${consultantUserId}/`;
  const resp = await client.send(
    new ListObjectsV2Command({ Bucket: BUCKET(), Prefix: prefix, MaxKeys: 1000 })
  );
  const keys = (resp.Contents || []).map(c => c.Key);
  const items = await Promise.all(keys.map(k => getObjectJson(k).catch(() => null)));
  return items
    .filter(b => b && b.status !== 'cancelled')
    .filter(b => b.scheduledAtUtc >= fromUtcIso && b.scheduledAtUtc < toUtcIso);
};

module.exports = {
  DAYS,
  emptyWeekly,
  normalizeAvailability,
  getAvailability,
  putAvailability,
  hasAnyAvailability,
  createBooking,
  updateBooking,
  cancelBooking,
  getBookingById,
  hasBookingAt,
  listBookingsByConsultantInRange,
  buildMeetingUrl,
};
