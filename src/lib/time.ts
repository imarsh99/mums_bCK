// Every day and clock time in the app is worked out in one home time zone,
// so an entry lands on the same day whoever is looking at it and from wherever.

export interface ZoneParts {
  y: number;
  m: number;
  d: number;
  h: number;
  min: number;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-AU', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(tz, f);
  }
  return f;
}

function toDate(at: string | Date | number): Date {
  return at instanceof Date ? at : new Date(at);
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** The zone to work in: a named zone, or the device's own when the setting says 'device'. */
export function resolveZone(setting: string): string {
  if (setting === 'device') return deviceZone();
  try {
    formatter(setting);
    return setting;
  } catch {
    return deviceZone();
  }
}

/** A short name for a zone, for the line that says whose clock the times are on. */
export function zoneLabel(tz: string): string {
  const city = tz.split('/').pop() ?? tz;
  return city.replace(/_/g, ' ');
}

export function zoneParts(at: string | Date | number, tz: string): ZoneParts {
  const found: Record<string, number> = {};
  for (const part of formatter(tz).formatToParts(toDate(at))) {
    if (part.type !== 'literal') found[part.type] = Number(part.value);
  }
  return {
    y: found.year ?? 1970,
    m: found.month ?? 1,
    d: found.day ?? 1,
    h: (found.hour ?? 0) % 24,
    min: found.minute ?? 0,
  };
}

/** The day an instant falls on in the zone, as YYYY-MM-DD. */
export function dayKey(at: string | Date | number, tz: string): string {
  const p = zoneParts(at, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** A clock time as people say it: 2:10 pm. */
export function formatTime(at: string | Date | number, tz: string): string {
  const p = zoneParts(at, tz);
  const hour = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${hour}:${pad(p.min)} ${p.h < 12 ? 'am' : 'pm'}`;
}

/** The value a time field holds: 14:10. */
export function timeFieldValue(at: string | Date | number, tz: string): string {
  const p = zoneParts(at, tz);
  return `${pad(p.h)}:${pad(p.min)}`;
}

function keyParts(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split('-').map(Number);
  return { y: y ?? 1970, m: m ?? 1, d: d ?? 1 };
}

/** A day key written out: Wednesday 30 December, or Wed 30 Dec. */
export function formatDay(key: string, style: 'long' | 'short' | 'year' = 'long'): string {
  const { y, m, d } = keyParts(key);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? '';
  const month = MONTHS[m - 1] ?? '';
  if (style === 'short') return `${weekday.slice(0, 3)} ${d} ${month.slice(0, 3)}`;
  if (style === 'year') return `${d} ${month} ${y}`;
  return `${weekday} ${d} ${month}`;
}

export function addDays(key: string, n: number): string {
  const { y, m, d } = keyParts(key);
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY_MS);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** The instant at which a wall clock in the zone reads the given day and time. */
export function zonedToUtc(key: string, hour: number, minute: number, tz: string): Date {
  const { y, m, d } = keyParts(key);
  const wanted = Date.UTC(y, m - 1, d, hour, minute);
  let guess = wanted;
  for (let i = 0; i < 3; i += 1) {
    const p = zoneParts(guess, tz);
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min);
    if (shown === wanted) break;
    guess += wanted - shown;
  }
  return new Date(guess);
}

/** The first instant of a day in the zone, in milliseconds. */
export function dayStart(key: string, tz: string): number {
  return zonedToUtc(key, 0, 0, tz).getTime();
}

/** A length of time: 40 min, 3 h, 3 h 10 min, 2 days. */
export function span(ms: number): string {
  const mins = Math.max(0, Math.round(ms / 60_000));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours >= 48) return `${Math.round(hours / 24)} days`;
  const rest = mins % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** How long ago: Just now, 5 min ago, 1 h 20 min ago, 2 days ago. */
export function ago(ms: number): string {
  if (ms < 60_000) return 'Just now';
  return `${span(ms)} ago`;
}

/** Today, Yesterday, or the day written short. */
export function relativeDay(key: string, todayKey: string): string {
  if (key === todayKey) return 'Today';
  if (key === addDays(todayKey, -1)) return 'Yesterday';
  return formatDay(key, 'short');
}

/** The run of day keys that ends on the given day, oldest first. */
export function lastDays(endKey: string, count: number): string[] {
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) out.push(addDays(endKey, -i));
  return out;
}
