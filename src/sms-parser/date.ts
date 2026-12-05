import { amountRegex, normalizeForExtraction, TIME_SOURCE } from './normalize';

// Dates are read and returned as calendar days in Africa/Cairo, like the rest of the app.
export const TIME_ZONE = 'Africa/Cairo';

export interface Ymd {
  year: number;
  month: number; // 1-12
  day: number;
}

export type DateSource = 'text' | 'received_at';

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7,
  أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};

const TIME_RE = new RegExp(TIME_SOURCE, 'gu');
const ISO_RE = /(?<!\d)(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g;
const NAMED_RE = /(?<!\d)(\d{1,2})[\s/\-.]*([A-Za-z؀-ۿ]{3,9})[\s/\-.,]*(\d{4}|\d{2})?(?!\d)/g;
// Same separator twice; "." only accepted with a year.
const NUMERIC_RE = /(?<!\d)(\d{1,2})([/\-.])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?!\d)/g;

const DAY_MS = 24 * 60 * 60 * 1000;
const toUtc = (d: Ymd) => Date.UTC(d.year, d.month - 1, d.day);

export function ymdToIso(d: Ymd): string {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
}

function makeDate(year: number, month: number, day: number): Ymd | null {
  const t = new Date(Date.UTC(year, month - 1, day));
  if (t.getUTCFullYear() !== year || t.getUTCMonth() !== month - 1 || t.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** Validates the date; a missing year comes from the received date. */
function build(day: number, month: number, year: number | null, recv: Ymd | null): Ymd | null {
  let y: number;
  if (year === null) {
    if (!recv) return null;
    y = recv.year;
  } else {
    y = year < 100 ? year + 2000 : year;
    if (y < 2000 || y > 2100) return null;
  }

  const result = makeDate(y, month, day);
  if (!result) return null;

  // "30/12" received on Jan 2 means last year, not the future
  if (year === null && recv && toUtc(result) > toUtc(recv) + 2 * DAY_MS) {
    return makeDate(y - 1, month, day);
  }
  return result;
}

/** The calendar day of an instant in Cairo. */
export function cairoDate(instant: Date): Ymd {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Finds the transaction date in the text; falls back to the day the SMS was received. */
export function extractDate(text: string, receivedAt: Date | null): { date: Ymd | null; source: DateSource | null } {
  const recv = receivedAt ? cairoDate(receivedAt) : null;

  // Blank out amounts and times (same length) so "5.12 EGP" or "11:47" is never read as a date.
  let t = normalizeForExtraction(text);
  t = t.replace(amountRegex(), (m) => ' '.repeat(m.length));
  t = t.replace(TIME_RE, (m) => ' '.repeat(m.length));

  // 1) 2026-09-20
  for (const m of t.matchAll(ISO_RE)) {
    const d = build(+m[3], +m[2], +m[1], recv);
    if (d) return { date: d, source: 'text' };
  }

  // 2) 02-SEP-2026, 20 سبتمبر 2026
  for (const m of t.matchAll(NAMED_RE)) {
    const month = MONTHS[m[2].toLowerCase()];
    if (!month) continue;
    const d = build(+m[1], month, m[3] ? +m[3] : null, recv);
    if (d) return { date: d, source: 'text' };
  }

  // 3) 20/09/2026, 20-09-26, 07/09. Day-first (Egypt), but some banks send month-first.
  for (const m of t.matchAll(NUMERIC_RE)) {
    const sep = m[2];
    if (sep === '.' && !m[4]) continue;
    const a = +m[1];
    const b = +m[3];
    const year = m[4] ? +m[4] : null;

    const options = [build(a, b, year, recv), build(b, a, year, recv)].filter((d): d is Ymd => d !== null);
    if (!options.length) continue;

    let d = options[0];
    if (options.length === 2 && toUtc(options[0]) !== toUtc(options[1]) && recv) {
      // Ambiguous (05-10): the reading closest to the arrival date
      const dist = (x: Ymd) => Math.abs(toUtc(x) - toUtc(recv));
      d = dist(options[1]) < dist(options[0]) ? options[1] : options[0];
    }
    return { date: d, source: 'text' };
  }

  // 4) No date in the text ("تم الآن خصم ..."): the arrival day
  if (recv) return { date: recv, source: 'received_at' };
  return { date: null, source: null };
}

/** The first clock time in the text, as 24h hours/minutes. */
export function extractTime(text: string): { hour: number; minute: number } | null {
  const t = normalizeForExtraction(text);
  for (const m of t.matchAll(new RegExp(TIME_SOURCE, 'gu'))) {
    let hour = +m[1];
    const minute = +m[2];
    const meridiem = (m[3] ?? '').toLowerCase() || (m[4] === 'ص' ? 'a' : m[4] === 'م' ? 'p' : '');
    if (meridiem === 'p' && hour < 12) hour += 12;
    if (meridiem === 'a' && hour === 12) hour = 0;
    if (hour < 24 && minute < 60) return { hour, minute };
  }
  return null;
}

/** The instant of a Cairo wall-clock time (handles Egypt's daylight saving). */
export function cairoInstant(d: Ymd, hour: number, minute: number): Date {
  const wall = Date.UTC(d.year, d.month - 1, d.day, hour, minute);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    guess = wall - cairoOffsetMs(new Date(guess));
  }
  return new Date(guess);
}

function cairoOffsetMs(instant: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}
