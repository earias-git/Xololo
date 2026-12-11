// XOLOLO 2026-12-11 — Xololo CRM PR 6 — generador de .ics (RFC 5545).
//
// Produce un calendar invite compatible con Google Calendar, Outlook,
// Apple Calendar y clientes clásicos de email. No depende de librerías.

const crypto = require('crypto');

const formatUtcForIcs = isoString => {
  // 2026-12-15T21:00:00.000Z → 20261215T210000Z
  const d = new Date(isoString);
  const pad = n => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
};

const escapeIcsText = s =>
  String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');

// Folds a line at 75 bytes per RFC 5545. Simplificado: cuenta chars,
// no bytes. Para ASCII (que es nuestro caso aquí) coinciden.
const foldLine = line => {
  if (line.length <= 75) return line;
  const out = [];
  let i = 0;
  while (i < line.length) {
    if (i === 0) {
      out.push(line.slice(0, 75));
      i = 75;
    } else {
      out.push(' ' + line.slice(i, i + 74));
      i += 74;
    }
  }
  return out.join('\r\n');
};

/**
 * Construye un .ics con un único VEVENT.
 *
 * @param {Object} opts
 * @param {String} opts.uid                stable across invites (misma ID = reschedule)
 * @param {String} opts.startUtcIso
 * @param {String} opts.endUtcIso
 * @param {String} opts.summary            título del evento
 * @param {String} [opts.description]
 * @param {String} [opts.location]
 * @param {Object} opts.organizer          { name, email }
 * @param {Array<{name, email}>} opts.attendees
 * @param {String} [opts.method]           REQUEST | CANCEL (default REQUEST)
 * @param {Number} [opts.sequence]         0 para la primera versión; ++ por update/cancel
 * @param {String} [opts.status]           CONFIRMED | CANCELLED (default CONFIRMED)
 */
const buildIcs = ({
  uid,
  startUtcIso,
  endUtcIso,
  summary,
  description = '',
  location = '',
  organizer,
  attendees = [],
  method = 'REQUEST',
  sequence = 0,
  status = 'CONFIRMED',
}) => {
  const uidFinal = uid || crypto.randomBytes(12).toString('hex') + '@xololo.mx';
  const now = formatUtcForIcs(new Date().toISOString());
  const dtStart = formatUtcForIcs(startUtcIso);
  const dtEnd = formatUtcForIcs(endUtcIso);
  const lines = [];
  lines.push('BEGIN:VCALENDAR');
  lines.push('VERSION:2.0');
  lines.push('PRODID:-//Xololo//Scheduler//ES');
  lines.push('CALSCALE:GREGORIAN');
  lines.push(`METHOD:${method}`);
  lines.push('BEGIN:VEVENT');
  lines.push(`UID:${uidFinal}`);
  lines.push(`DTSTAMP:${now}`);
  lines.push(`DTSTART:${dtStart}`);
  lines.push(`DTEND:${dtEnd}`);
  lines.push(`SUMMARY:${escapeIcsText(summary)}`);
  if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);
  if (organizer?.email) {
    lines.push(
      `ORGANIZER;CN=${escapeIcsText(organizer.name || organizer.email)}:mailto:${
        organizer.email
      }`
    );
  }
  for (const a of attendees) {
    if (!a?.email) continue;
    lines.push(
      `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN=${escapeIcsText(
        a.name || a.email
      )}:mailto:${a.email}`
    );
  }
  lines.push(`STATUS:${status}`);
  lines.push(`SEQUENCE:${Math.max(0, Number(sequence) || 0)}`);
  lines.push('END:VEVENT');
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
};

module.exports = {
  buildIcs,
};
