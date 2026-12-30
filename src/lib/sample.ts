// Invented entries that show how the app looks with a week in it.
// Every one is marked as a sample and can be cleared in one press.

import { addDays, dayKey, zonedToUtc } from './time';
import type { DailyCheck, LogEvent, Medicine, Sleep } from './types';

const WHEN_NEEDED: [number, number][][] = [
  [[10, 40], [15, 10], [21, 20]],
  [[11, 15], [16, 30]],
  [[9, 50], [14, 20], [20, 45]],
  [[12, 5], [17, 40]],
  [[10, 10], [15, 45], [22, 0]],
  [[11, 30], [16, 10]],
  [[10, 25], [14, 50], [19, 5]],
];
const WALK = [10, 5, 20, 10, 0, 10, 20];
const SLEEP: Sleep[] = ['ok', 'bad', 'good', 'ok', 'bad', 'ok', 'good'];
const BOWELS = [true, false, true, true, false, true, true];
const DIZZY = [false, true, false, false, true, false, false];

export interface SampleSet {
  events: LogEvent[];
  checks: Record<string, DailyCheck>;
}

export function makeSample(
  medicines: readonly Medicine[],
  people: readonly string[],
  tz: string,
  nowMs: number,
): SampleSet {
  const live = medicines.filter((m) => !m.archived).sort((a, b) => a.order - b.order);
  const regular = live.filter((m) => m.role === 'regular');
  const whenNeeded = live.find((m) => m.role === 'breakthrough') ?? null;
  const first = people[0] ?? 'me';
  const second = people[1] ?? first;
  const today = dayKey(nowMs, tz);

  const events: LogEvent[] = [];
  const checks: Record<string, DailyCheck> = {};
  let count = 0;

  const when = (day: string, h: number, m: number, plusMin: number): string =>
    new Date(zonedToUtc(day, h, m, tz).getTime() + plusMin * 60_000).toISOString();
  const keep = (e: LogEvent): void => {
    if (Date.parse(e.at) <= nowMs) events.push(e);
  };
  const nextId = (): string => {
    count += 1;
    return `sample-${count}`;
  };

  for (let back = 6; back >= 0; back -= 1) {
    const day = addDays(today, -back);
    const i = 6 - back;

    keep({ type: 'pain', id: nextId(), at: when(day, 7, 20, 0), by: first, sample: true, score: 5 + (i % 2) });

    const routine = regular[0];
    if (routine) {
      keep({ type: 'dose', id: nextId(), at: when(day, 7, 30, 0), by: first, sample: true, medId: routine.id });
      keep({
        type: 'dose',
        id: nextId(),
        at: when(day, 19, 30, i % 3),
        by: i % 2 === 0 ? second : first,
        sample: true,
        medId: routine.id,
      });
    }
    const other = regular[1];
    if (other) {
      keep({ type: 'dose', id: nextId(), at: when(day, 8, 0, 0), by: first, sample: true, medId: other.id });
    }

    if (whenNeeded) {
      const slots = WHEN_NEEDED[i] ?? [];
      slots.forEach(([h, m], k) => {
        keep({ type: 'pain', id: nextId(), at: when(day, h, m, -5), by: first, sample: true, score: 6 + ((i + k) % 3) });
        keep({
          type: 'dose',
          id: nextId(),
          at: when(day, h, m, 0),
          by: k === 1 && i % 2 === 0 ? second : first,
          sample: true,
          medId: whenNeeded.id,
        });
        keep({
          type: 'relief',
          id: nextId(),
          at: when(day, h, m, 35 + ((i * 7 + k * 5) % 20)),
          by: first,
          sample: true,
          kind: 'working',
        });
        keep({ type: 'pain', id: nextId(), at: when(day, h, m, 75), by: first, sample: true, score: 3 + ((i + k) % 2) });
        keep({
          type: 'relief',
          id: nextId(),
          at: when(day, h, m, 180 + ((i * 13 + k * 17) % 70)),
          by: first,
          sample: true,
          kind: 'wearing_off',
        });
      });
    }

    if (back > 0) {
      checks[day] = {
        walkMin: WALK[i] ?? 10,
        sleep: SLEEP[i] ?? 'ok',
        bowels: BOWELS[i] ?? true,
        dizzy: DIZZY[i] ?? false,
        fall: false,
        sample: true,
      };
    }
  }

  return { events, checks };
}
