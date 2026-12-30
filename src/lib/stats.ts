// The sums behind History and the summary. Pure functions: they describe what
// was logged and never say what anyone should take or do.

import { dayKey, formatDay, span } from './time';
import type { DailyCheck, DoseEvent, LogEvent, Medicine, ReliefEvent } from './types';

/** "It's working" counts towards a dose only if it comes within this long of it. */
export const ONSET_WINDOW_MS = 6 * 3_600_000;
/** "It's wearing off" closes a spell of relief only if it comes within this long of its start. */
export const RELIEF_WINDOW_MS = 24 * 3_600_000;

export interface Onset {
  doseId: string;
  workingId: string;
  medId: string;
  ms: number;
  day: string;
}

export interface ReliefSpan {
  workingId: string;
  wearingId: string;
  medId: string | null;
  startMs: number;
  endMs: number;
  ms: number;
  day: string;
}

export interface OpenRelief {
  workingId: string;
  medId: string | null;
  startMs: number;
}

export interface Pairing {
  onsets: Onset[];
  spans: ReliefSpan[];
  /** Relief that has started and has not yet been marked as wearing off. */
  open: OpenRelief | null;
  onsetByWorking: Map<string, Onset>;
  spanByWearing: Map<string, ReliefSpan>;
}

export function sortEvents<T extends LogEvent>(events: readonly T[]): T[] {
  return [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/**
 * Joins the relief buttons to the doses around them.
 * - "Working" is tied to a dose from the six hours before it: the latest when-needed
 *   medicine if one was taken, because that is the one taken for the pain, and
 *   otherwise the latest dose of anything. Only the first "working" counts for a dose.
 * - A "wearing off" closes the most recent "working" that is still open, within a day.
 */
export function pairRelief(
  events: readonly LogEvent[],
  tz: string,
  whenNeeded: ReadonlySet<string> = new Set(),
): Pairing {
  const onsets: Onset[] = [];
  const spans: ReliefSpan[] = [];
  const onsetByWorking = new Map<string, Onset>();
  const spanByWearing = new Map<string, ReliefSpan>();
  const dosesWithOnset = new Set<string>();
  const doses: DoseEvent[] = [];
  let open: { ev: ReliefEvent; medId: string | null } | null = null;

  for (const e of sortEvents(events)) {
    const t = Date.parse(e.at);
    if (e.type === 'dose') {
      doses.push(e);
    } else if (e.type === 'relief' && e.kind === 'working') {
      let medId: string | null = null;
      const recent = doses.filter((d) => t - Date.parse(d.at) <= ONSET_WINDOW_MS);
      const dose = [...recent].reverse().find((d) => whenNeeded.has(d.medId)) ?? recent[recent.length - 1];
      if (dose) {
        medId = dose.medId;
        if (!dosesWithOnset.has(dose.id)) {
          dosesWithOnset.add(dose.id);
          const onset: Onset = {
            doseId: dose.id,
            workingId: e.id,
            medId,
            ms: t - Date.parse(dose.at),
            day: dayKey(dose.at, tz),
          };
          onsets.push(onset);
          onsetByWorking.set(e.id, onset);
        }
      }
      open = { ev: e, medId };
    } else if (e.type === 'relief' && e.kind === 'wearing_off') {
      if (open) {
        const startMs = Date.parse(open.ev.at);
        const ms = t - startMs;
        if (ms >= 0 && ms <= RELIEF_WINDOW_MS) {
          const reliefSpan: ReliefSpan = {
            workingId: open.ev.id,
            wearingId: e.id,
            medId: open.medId,
            startMs,
            endMs: t,
            ms,
            day: dayKey(open.ev.at, tz),
          };
          spans.push(reliefSpan);
          spanByWearing.set(e.id, reliefSpan);
        }
        open = null;
      }
    }
  }

  return {
    onsets,
    spans,
    open: open ? { workingId: open.ev.id, medId: open.medId, startMs: Date.parse(open.ev.at) } : null,
    onsetByWorking,
    spanByWearing,
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return upper;
  return ((sorted[mid - 1] ?? 0) + upper) / 2;
}

export interface PainStats {
  n: number;
  min: number;
  max: number;
  avg: number;
}

function painStats(scores: readonly number[]): PainStats | null {
  if (scores.length === 0) return null;
  const total = scores.reduce((sum, s) => sum + s, 0);
  return { n: scores.length, min: Math.min(...scores), max: Math.max(...scores), avg: total / scores.length };
}

export function groupByDay(events: readonly LogEvent[], tz: string): Map<string, LogEvent[]> {
  const out = new Map<string, LogEvent[]>();
  for (const e of sortEvents(events)) {
    const key = dayKey(e.at, tz);
    const list = out.get(key);
    if (list) list.push(e);
    else out.set(key, [e]);
  }
  return out;
}

export interface DaySummary {
  day: string;
  events: LogEvent[];
  /** How many times each medicine was logged, by medicine id. */
  doses: Record<string, number>;
  pain: PainStats | null;
  onsets: Onset[];
  spans: ReliefSpan[];
  check: DailyCheck | null;
}

export function summariseDay(
  day: string,
  dayEvents: readonly LogEvent[],
  pairing: Pairing,
  checks: Readonly<Record<string, DailyCheck>>,
): DaySummary {
  const doses: Record<string, number> = {};
  const scores: number[] = [];
  for (const e of dayEvents) {
    if (e.type === 'dose') doses[e.medId] = (doses[e.medId] ?? 0) + 1;
    if (e.type === 'pain') scores.push(e.score);
  }
  return {
    day,
    events: [...dayEvents],
    doses,
    pain: painStats(scores),
    onsets: pairing.onsets.filter((o) => o.day === day),
    spans: pairing.spans.filter((s) => s.day === day),
    check: checks[day] ?? null,
  };
}

export interface RangeSummary {
  days: string[];
  /** Days in the range with at least one entry or an end of day check. */
  activeDays: string[];
  doseTotals: Record<string, number>;
  pain: PainStats | null;
  onsetByMed: Record<string, { n: number; medianMs: number }>;
  relief: { n: number; medianMs: number } | null;
  walk: { n: number; avgMin: number } | null;
  sleep: { good: number; ok: number; bad: number };
  noBowelDays: number;
  dizzyDays: number;
  fallDays: number;
  perDay: DaySummary[];
}

export function summariseRange(
  days: readonly string[],
  events: readonly LogEvent[],
  checks: Readonly<Record<string, DailyCheck>>,
  tz: string,
  whenNeeded: ReadonlySet<string> = new Set(),
): RangeSummary {
  const pairing = pairRelief(events, tz, whenNeeded);
  const byDay = groupByDay(events, tz);
  const perDay = days.map((day) => summariseDay(day, byDay.get(day) ?? [], pairing, checks));
  const active = perDay.filter((d) => d.events.length > 0 || d.check !== null);

  const doseTotals: Record<string, number> = {};
  const scores: number[] = [];
  const onsetLists: Record<string, number[]> = {};
  const reliefLengths: number[] = [];
  const walks: number[] = [];
  const sleep = { good: 0, ok: 0, bad: 0 };
  let noBowelDays = 0;
  let dizzyDays = 0;
  let fallDays = 0;

  for (const d of perDay) {
    for (const [medId, n] of Object.entries(d.doses)) doseTotals[medId] = (doseTotals[medId] ?? 0) + n;
    for (const e of d.events) if (e.type === 'pain') scores.push(e.score);
    for (const o of d.onsets) (onsetLists[o.medId] ??= []).push(o.ms);
    for (const s of d.spans) reliefLengths.push(s.ms);
    const c = d.check;
    if (c) {
      if (c.walkMin !== undefined) walks.push(c.walkMin);
      if (c.sleep) sleep[c.sleep] += 1;
      if (c.bowels === false) noBowelDays += 1;
      if (c.dizzy === true) dizzyDays += 1;
      if (c.fall === true) fallDays += 1;
    }
  }

  const onsetByMed: Record<string, { n: number; medianMs: number }> = {};
  for (const [medId, list] of Object.entries(onsetLists)) {
    onsetByMed[medId] = { n: list.length, medianMs: median(list) };
  }

  return {
    days: [...days],
    activeDays: active.map((d) => d.day),
    doseTotals,
    pain: painStats(scores),
    onsetByMed,
    relief: reliefLengths.length > 0 ? { n: reliefLengths.length, medianMs: median(reliefLengths) } : null,
    walk: walks.length > 0 ? { n: walks.length, avgMin: walks.reduce((s, w) => s + w, 0) / walks.length } : null,
    sleep,
    noBowelDays,
    dizzyDays,
    fallDays,
    perDay,
  };
}

function times(n: number): string {
  return n === 1 ? 'once' : `${n} times`;
}

function daysWord(n: number): string {
  return n === 1 ? '1 day' : `${n} days`;
}

function nameOf(meds: readonly Medicine[], id: string): string {
  return meds.find((m) => m.id === id)?.name ?? 'A medicine no longer on the list';
}

function oneDecimal(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
}

/** One day in plain sentences, for the History page. */
export function daySentences(d: DaySummary, meds: readonly Medicine[]): string[] {
  const out: string[] = [];
  const listed = meds.filter((m) => d.doses[m.id]);
  const unlisted = Object.keys(d.doses).filter((id) => !meds.some((m) => m.id === id));
  for (const m of listed) out.push(`${m.name}, ${times(d.doses[m.id] ?? 0)}.`);
  for (const id of unlisted) out.push(`${nameOf(meds, id)}, ${times(d.doses[id] ?? 0)}.`);
  if (d.pain) {
    out.push(
      d.pain.min === d.pain.max
        ? `Pain ${d.pain.min}.`
        : `Pain from ${d.pain.min} to ${d.pain.max}, average ${oneDecimal(d.pain.avg)}.`,
    );
  }
  if (d.onsets.length > 0) out.push(`Relief started about ${span(median(d.onsets.map((o) => o.ms)))} after a dose.`);
  if (d.spans.length > 0) out.push(`Relief lasted about ${span(median(d.spans.map((s) => s.ms)))}.`);
  return out;
}

/** The whole range in plain sentences, to read out or copy for an appointment. */
export function summaryLines(r: RangeSummary, meds: readonly Medicine[]): string[] {
  const first = r.days[0];
  const last = r.days[r.days.length - 1];
  if (!first || !last) return [];
  const out: string[] = [];
  out.push(`${formatDay(first, 'year')} to ${formatDay(last, 'year')}. Entries on ${daysWord(r.activeDays.length)} of ${r.days.length}.`);
  if (r.activeDays.length === 0) {
    out.push('Nothing was logged in this time.');
    return out;
  }

  const ids = [
    ...meds.filter((m) => r.doseTotals[m.id]).map((m) => m.id),
    ...Object.keys(r.doseTotals).filter((id) => !meds.some((m) => m.id === id)),
  ];
  for (const id of ids) {
    const total = r.doseTotals[id] ?? 0;
    out.push(`${nameOf(meds, id)}: logged ${times(total)}, about ${oneDecimal(total / r.activeDays.length)} a day on the days with entries.`);
  }
  if (r.pain) {
    out.push(`Pain scores: ${r.pain.n} logged. Average ${oneDecimal(r.pain.avg)}, lowest ${r.pain.min}, highest ${r.pain.max}.`);
  }
  for (const [id, o] of Object.entries(r.onsetByMed)) {
    out.push(`After ${nameOf(meds, id)}, relief usually started in about ${span(o.medianMs)} (marked ${times(o.n)}).`);
  }
  if (r.relief) out.push(`Relief usually lasted about ${span(r.relief.medianMs)} (marked ${times(r.relief.n)}).`);
  if (r.walk) out.push(`Walking: about ${Math.round(r.walk.avgMin)} minutes a day, on the ${daysWord(r.walk.n)} it was recorded.`);
  const nights = r.sleep.good + r.sleep.ok + r.sleep.bad;
  if (nights > 0) out.push(`Sleep: good on ${r.sleep.good}, OK on ${r.sleep.ok}, bad on ${r.sleep.bad} of ${nights} nights recorded.`);
  if (r.noBowelDays > 0) out.push(`Bowels not opened on ${daysWord(r.noBowelDays)}.`);
  if (r.dizzyDays > 0) out.push(`Dizzy or drowsy on ${daysWord(r.dizzyDays)}.`);
  if (r.fallDays > 0) out.push(`A fall or near fall on ${daysWord(r.fallDays)}.`);
  out.push('"Usually" is the middle value of what was marked. This is a record of what was logged, not medical advice.');
  return out;
}
