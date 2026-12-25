// RFC 5545 calendar export: all-day events with a 9:00 AM day-before alarm.
import { toDate } from './dates.js';

const pad = n => String(n).padStart(2, '0');

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeText(s) {
  return String(s == null ? '' : s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold a content line to ≤ 75 octets per physical line (continuation lines start with one space). */
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '', curBytes = 0, limit = 75;
  for (const ch of line) { // iterates by code point, so multi-byte chars are never split
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      out.push(cur);
      cur = ' ' + ch; curBytes = 1 + b; limit = 75;
    } else { cur += ch; curBytes += b; }
  }
  if (cur) out.push(cur);
  return out.join('\r\n');
}

const dateValue = d => { const x = toDate(d); return `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}`; };
const nextDay = d => { const x = toDate(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1); };
function utcStamp(d) {
  const x = d instanceof Date ? d : new Date(d);
  return `${x.getUTCFullYear()}${pad(x.getUTCMonth() + 1)}${pad(x.getUTCDate())}T${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}${pad(x.getUTCSeconds())}Z`;
}
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

/**
 * buildICS(events, { calName, now, alarm }) → string with CRLF line endings.
 * events: [{ id?, date:'YYYY-MM-DD', title, detail?, url? }] (the shape benefits.upcoming() returns)
 */
export function buildICS(events, { calName = 'Clutch reminders', now = new Date(), alarm = true } = {}) {
  const stamp = utcStamp(now);
  const L = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Clutch//Card rewards reminders//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calName)}`,
    `NAME:${escapeText(calName)}`,
  ];
  for (const e of events || []) {
    if (!e || !e.date) continue;
    const uidBase = e.id ? String(e.id).replace(/[^A-Za-z0-9._-]/g, '-') : `clutch-${hash(e.date + '|' + e.title)}`;
    L.push(
      'BEGIN:VEVENT',
      `UID:${uidBase}@clutch.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateValue(e.date)}`,
      `DTEND;VALUE=DATE:${dateValue(nextDay(e.date))}`,
      `SUMMARY:${escapeText(e.title || 'Clutch reminder')}`,
    );
    if (e.detail) L.push(`DESCRIPTION:${escapeText(e.detail)}`);
    if (e.url) L.push(`URL:${String(e.url).replace(/[\r\n]/g, '')}`);
    L.push('TRANSP:TRANSPARENT', 'CATEGORIES:Clutch');
    if (alarm) {
      L.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeText(e.title || 'Clutch reminder')}`,
        'TRIGGER:-PT15H', // 9:00 AM the day before an all-day event
        'END:VALARM',
      );
    }
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}

/** Browser helper: object URL for downloading the .ics (null in Node). */
export function icsObjectUrl(text) {
  try { return URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' })); } catch { return null; }
}
