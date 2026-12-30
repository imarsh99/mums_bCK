// How an entry is put into words, in one place, so every screen says it the same way.

import type { Pairing } from './stats';
import { ago, dayKey, formatTime, relativeDay, span } from './time';
import type { DailyCheck, DoseEvent, LogEvent, Medicine } from './types';

export const GONE = 'A medicine no longer on the list';

export function activeMeds(meds: readonly Medicine[]): Medicine[] {
  return meds.filter((m) => !m.archived).sort((a, b) => a.order - b.order);
}

/** The ids of the medicines taken when needed, which are the ones taken for the pain itself. */
export function whenNeededIds(meds: readonly Medicine[]): Set<string> {
  return new Set(meds.filter((m) => m.role === 'breakthrough').map((m) => m.id));
}

export function findMed(meds: readonly Medicine[], id: string): Medicine | null {
  return meds.find((m) => m.id === id) ?? null;
}

export function medName(meds: readonly Medicine[], id: string): string {
  return findMed(meds, id)?.name ?? GONE;
}

/** The most recent time a medicine was logged, up to now. */
export function lastDoseOf(events: readonly LogEvent[], medId: string, nowMs: number): DoseEvent | null {
  let best: DoseEvent | null = null;
  for (const e of events) {
    if (e.type !== 'dose' || e.medId !== medId) continue;
    if (Date.parse(e.at) > nowMs) continue;
    if (!best || e.at > best.at) best = e;
  }
  return best;
}

/** When a medicine was last logged, in words. It says what was recorded and nothing about what to take next. */
export function lastLoggedPhrase(last: DoseEvent | null, nowMs: number, tz: string): string {
  if (!last) return 'Not logged yet';
  const today = dayKey(nowMs, tz);
  const day = dayKey(last.at, tz);
  const clock = formatTime(last.at, tz);
  const since = ago(Math.max(0, nowMs - Date.parse(last.at)));
  if (day === today) return `Last logged at ${clock}, ${since.toLowerCase()}`;
  return `Last logged ${relativeDay(day, today).toLowerCase()} at ${clock}, ${since.toLowerCase()}`;
}

/** A day's check in short sentences. */
export function checkSentences(check: DailyCheck | null): string[] {
  if (!check) return [];
  const out: string[] = [];
  if (check.walkMin !== undefined) {
    if (check.walkMin === 0) out.push('No walking.');
    else if (check.walkMin >= 30) out.push('Walked 30 min or more.');
    else out.push(`Walked ${check.walkMin} min.`);
  }
  if (check.sleep === 'good') out.push('Slept well.');
  if (check.sleep === 'ok') out.push('Slept OK.');
  if (check.sleep === 'bad') out.push('Slept badly.');
  if (check.bowels === false) out.push('Bowels not opened.');
  if (check.dizzy) out.push('Dizzy or drowsy.');
  if (check.fall) out.push('A fall or near fall.');
  return out;
}

export type PainBand = 'low' | 'mid' | 'high';

export function painBand(score: number): PainBand {
  if (score <= 3) return 'low';
  if (score <= 6) return 'mid';
  return 'high';
}

export interface Described {
  title: string;
  detail: string | null;
}

export function describeEvent(e: LogEvent, meds: readonly Medicine[], pairing: Pairing): Described {
  switch (e.type) {
    case 'dose': {
      const med = findMed(meds, e.medId);
      return { title: med ? med.name : GONE, detail: med && med.dose ? med.dose : null };
    }
    case 'pain':
      return { title: `Pain ${e.score} out of 10`, detail: null };
    case 'relief': {
      if (e.kind === 'working') {
        const onset = pairing.onsetByWorking.get(e.id);
        return {
          title: 'The medicine is working',
          detail: onset ? `${span(onset.ms)} after ${medName(meds, onset.medId)}` : null,
        };
      }
      const relief = pairing.spanByWearing.get(e.id);
      return { title: 'It is wearing off', detail: relief ? `Relief lasted ${span(relief.ms)}` : null };
    }
    case 'note':
      return { title: e.text, detail: null };
  }
}
