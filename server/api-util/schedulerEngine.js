// XOLOLO 2026-12-11 — Xololo CRM PR 6 — generador de slots.
//
// Dado un availability (timezone, weeklySlots, slotDurationMinutes) y la
// lista de bookings confirmados, devuelve los slots libres en los
// próximos `windowDays` días.
//
// Trabaja en el timezone del consultor para que los horarios configurados
// (ej. "lunes 9-13") caigan en los días de pared correctos.

const moment = require('moment-timezone');

const { DAYS, listBookingsByConsultantInRange } = require('./schedulerStorage');

const DAY_INDEX_TO_NAME = {
  0: 'sun',
  1: 'mon',
  2: 'tue',
  3: 'wed',
  4: 'thu',
  5: 'fri',
  6: 'sat',
};

/**
 * Genera slots libres para un consultor.
 *
 * @param {Object} availability   schedulerStorage.getAvailability shape
 * @param {String} consultantUserId
 * @param {Date}   [now]          para tests; default = Date.now()
 * @returns {Promise<{slots: Array<{startUtcIso, startLocal, endUtcIso, label}>, timezone, durationMinutes}>}
 */
const generateFreeSlots = async (availability, consultantUserId, now = new Date()) => {
  if (!availability) {
    return { slots: [], timezone: 'America/Mexico_City', durationMinutes: 30 };
  }
  const tz = availability.timezone || 'America/Mexico_City';
  const duration = Number(availability.slotDurationMinutes) || 30;
  const leadMin = Number(availability.leadTimeMinutes) || 120;
  const windowDays = Number(availability.windowDays) || 14;

  const earliestLocal = moment.tz(now, tz).add(leadMin, 'minutes');
  const windowEndUtc = moment.utc(now).add(windowDays, 'days').toDate();

  // Trae todos los bookings del rango para detectar conflictos.
  const bookings = await listBookingsByConsultantInRange(
    consultantUserId,
    moment.utc(now).toISOString(),
    windowEndUtc.toISOString()
  );
  const busy = new Set(bookings.map(b => b.scheduledAtUtc));

  const slots = [];
  for (let d = 0; d < windowDays; d++) {
    const dayLocal = moment.tz(now, tz).startOf('day').add(d, 'days');
    const dayName = DAY_INDEX_TO_NAME[dayLocal.day()];
    const ranges = availability.weeklySlots?.[dayName] || [];
    for (const r of ranges) {
      const [sh, sm] = r.start.split(':').map(Number);
      const [eh, em] = r.end.split(':').map(Number);
      const rangeStart = dayLocal.clone().hour(sh).minute(sm).second(0).millisecond(0);
      const rangeEnd = dayLocal.clone().hour(eh).minute(em).second(0).millisecond(0);
      let cursor = rangeStart.clone();
      while (cursor.clone().add(duration, 'minutes').isSameOrBefore(rangeEnd)) {
        if (cursor.isAfter(earliestLocal)) {
          const startUtc = cursor.clone().utc();
          const utcIso = startUtc.toISOString();
          if (!busy.has(utcIso)) {
            slots.push({
              startUtcIso: utcIso,
              startLocal: cursor.format('YYYY-MM-DDTHH:mm'),
              endUtcIso: cursor.clone().add(duration, 'minutes').utc().toISOString(),
              label: cursor.format('ddd D MMM · HH:mm'),
              dateKey: cursor.format('YYYY-MM-DD'),
              timeLabel: cursor.format('HH:mm'),
            });
          }
        }
        cursor.add(duration, 'minutes');
      }
    }
  }

  return {
    slots,
    timezone: tz,
    durationMinutes: duration,
    windowDays,
  };
};

/**
 * Agrupa slots por día — útil para la UI: [{ date, dateLabel, slots: [...] }].
 */
const groupSlotsByDay = ({ slots, timezone }) => {
  const byDay = new Map();
  for (const s of slots) {
    const key = s.dateKey;
    if (!byDay.has(key)) {
      const m = moment.tz(s.startUtcIso, timezone);
      byDay.set(key, {
        date: key,
        dateLabel: m.format('dddd D [de] MMMM'),
        slots: [],
      });
    }
    byDay.get(key).slots.push(s);
  }
  return Array.from(byDay.values());
};

module.exports = {
  generateFreeSlots,
  groupSlotsByDay,
  DAYS,
};
