import { describe, expect, it } from 'vitest';
import { daySentences, median, pairRelief, summariseDay, summariseRange, summaryLines, groupByDay } from '../src/lib/stats';
import { zonedToUtc } from '../src/lib/time';
import type { LogEvent, Medicine } from '../src/lib/types';

const TZ = 'Australia/Perth';

const MEDS: Medicine[] = [
  { id: 'slow', name: 'Slow One', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, order: 1 },
  { id: 'quick', name: 'Quick One', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, order: 2 },
];

let n = 0;
function at(day: string, h: number, m: number): string {
  return zonedToUtc(day, h, m, TZ).toISOString();
}
function dose(day: string, h: number, m: number, medId: string): LogEvent {
  n += 1;
  return { type: 'dose', id: `d${n}`, at: at(day, h, m), by: 'a', medId };
}
function pain(day: string, h: number, m: number, score: number): LogEvent {
  n += 1;
  return { type: 'pain', id: `p${n}`, at: at(day, h, m), by: 'a', score };
}
function working(day: string, h: number, m: number): LogEvent {
  n += 1;
  return { type: 'relief', id: `w${n}`, at: at(day, h, m), by: 'a', kind: 'working' };
}
function wearing(day: string, h: number, m: number): LogEvent {
  n += 1;
  return { type: 'relief', id: `x${n}`, at: at(day, h, m), by: 'a', kind: 'wearing_off' };
}

describe('joining relief to doses', () => {
  it('measures onset from the dose and relief from working to wearing off', () => {
    const d = dose('2026-12-28', 10, 0, 'quick');
    const w = working('2026-12-28', 10, 40);
    const x = wearing('2026-12-28', 13, 40);
    const p = pairRelief([x, w, d], TZ);
    expect(p.onsets).toHaveLength(1);
    expect(p.onsets[0]).toMatchObject({ doseId: d.id, medId: 'quick', ms: 40 * 60_000, day: '2026-12-28' });
    expect(p.spans).toHaveLength(1);
    expect(p.spans[0]).toMatchObject({ medId: 'quick', ms: 180 * 60_000, day: '2026-12-28' });
    expect(p.onsetByWorking.get(w.id)?.ms).toBe(40 * 60_000);
    expect(p.spanByWearing.get(x.id)?.ms).toBe(180 * 60_000);
    expect(p.open).toBeNull();
  });

  it('counts only the first "working" after a dose, and closes the latest one', () => {
    const d = dose('2026-12-28', 10, 0, 'quick');
    const w1 = working('2026-12-28', 10, 30);
    const w2 = working('2026-12-28', 10, 50);
    const x = wearing('2026-12-28', 12, 50);
    const p = pairRelief([d, w1, w2, x], TZ);
    expect(p.onsets).toHaveLength(1);
    expect(p.onsets[0]?.workingId).toBe(w1.id);
    expect(p.spans).toHaveLength(1);
    expect(p.spans[0]?.workingId).toBe(w2.id);
    expect(p.spans[0]?.ms).toBe(120 * 60_000);
  });

  it('does not tie "working" to a dose more than six hours earlier', () => {
    const d = dose('2026-12-28', 8, 0, 'slow');
    const w = working('2026-12-28', 14, 30);
    const p = pairRelief([d, w], TZ);
    expect(p.onsets).toHaveLength(0);
    expect(p.open).toMatchObject({ workingId: w.id, medId: null });
  });

  it('ignores "wearing off" with nothing open, and one more than a day later', () => {
    const lonely = wearing('2026-12-27', 9, 0);
    const d = dose('2026-12-28', 10, 0, 'quick');
    const w = working('2026-12-28', 10, 30);
    const late = wearing('2026-12-29', 18, 0);
    const p = pairRelief([lonely, d, w, late], TZ);
    expect(p.spans).toHaveLength(0);
    expect(p.open).toBeNull();
  });

  it('files relief that runs past midnight under the day it started', () => {
    const d = dose('2026-12-28', 22, 0, 'quick');
    const w = working('2026-12-28', 22, 40);
    const x = wearing('2026-12-29', 1, 40);
    const p = pairRelief([d, w, x], TZ);
    expect(p.spans[0]).toMatchObject({ day: '2026-12-28', ms: 180 * 60_000 });
  });

  it('ties "working" to the when-needed medicine, not to a routine dose taken after it', () => {
    const quick = dose('2026-12-28', 19, 5, 'quick');
    const slow = dose('2026-12-28', 19, 30, 'slow');
    const w = working('2026-12-28', 19, 52);
    const x = wearing('2026-12-28', 22, 52);

    const plain = pairRelief([quick, slow, w, x], TZ);
    expect(plain.onsets[0]).toMatchObject({ doseId: slow.id, medId: 'slow', ms: 22 * 60_000 });

    const aware = pairRelief([quick, slow, w, x], TZ, new Set(['quick']));
    expect(aware.onsets).toHaveLength(1);
    expect(aware.onsets[0]).toMatchObject({ doseId: quick.id, medId: 'quick', ms: 47 * 60_000 });
    expect(aware.spans[0]).toMatchObject({ medId: 'quick', ms: 180 * 60_000 });
  });

  it('falls back to the routine dose when no when-needed medicine was taken', () => {
    const slow = dose('2026-12-28', 7, 30, 'slow');
    const w = working('2026-12-28', 8, 30);
    const p = pairRelief([slow, w], TZ, new Set(['quick']));
    expect(p.onsets[0]).toMatchObject({ medId: 'slow', ms: 60 * 60_000 });
  });

  it('leaves relief open when a new dose arrives before it wears off', () => {
    const d1 = dose('2026-12-28', 10, 0, 'quick');
    const w = working('2026-12-28', 10, 40);
    const d2 = dose('2026-12-28', 12, 0, 'slow');
    const p = pairRelief([d1, w, d2], TZ);
    expect(p.open).toMatchObject({ workingId: w.id, medId: 'quick' });
  });
});

describe('sums', () => {
  it('finds the middle value', () => {
    expect(median([])).toBe(0);
    expect(median([5])).toBe(5);
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 3, 5, 100])).toBe(4);
  });

  const events: LogEvent[] = [
    dose('2026-12-28', 7, 30, 'slow'),
    pain('2026-12-28', 9, 55, 7),
    dose('2026-12-28', 10, 0, 'quick'),
    working('2026-12-28', 10, 40),
    pain('2026-12-28', 11, 15, 3),
    wearing('2026-12-28', 13, 40),
    dose('2026-12-28', 15, 0, 'quick'),
    working('2026-12-28', 16, 0),
    wearing('2026-12-28', 20, 0),
    dose('2026-12-29', 7, 30, 'slow'),
    pain('2026-12-29', 8, 0, 5),
    dose('2026-12-29', 23, 50, 'quick'),
  ];
  const checks = {
    '2026-12-28': { walkMin: 10, sleep: 'good' as const, bowels: true, dizzy: false, fall: false },
    '2026-12-29': { walkMin: 20, sleep: 'bad' as const, bowels: false, dizzy: true, fall: false },
  };

  it('sums one day', () => {
    const pairing = pairRelief(events, TZ);
    const byDay = groupByDay(events, TZ);
    const day = summariseDay('2026-12-28', byDay.get('2026-12-28') ?? [], pairing, checks);
    expect(day.doses).toEqual({ slow: 1, quick: 2 });
    expect(day.pain).toEqual({ n: 2, min: 3, max: 7, avg: 5 });
    expect(day.onsets.map((o) => o.ms / 60_000)).toEqual([40, 60]);
    expect(day.spans.map((s) => s.ms / 60_000)).toEqual([180, 240]);
    expect(daySentences(day, MEDS)).toEqual([
      'Slow One, once.',
      'Quick One, 2 times.',
      'Pain from 3 to 7, average 5.',
      'Relief started about 50 min after a dose.',
      'Relief lasted about 3 h 30 min.',
    ]);
  });

  it('keeps a late night dose on the day it was taken', () => {
    const byDay = groupByDay(events, TZ);
    expect(byDay.get('2026-12-29')?.filter((e) => e.type === 'dose')).toHaveLength(2);
    expect(byDay.has('2026-12-30')).toBe(false);
  });

  it('sums a range and averages over the days that have entries', () => {
    const r = summariseRange(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30'], events, checks, TZ);
    expect(r.activeDays).toEqual(['2026-12-28', '2026-12-29']);
    expect(r.doseTotals).toEqual({ slow: 2, quick: 3 });
    expect(r.pain).toEqual({ n: 3, min: 3, max: 7, avg: 5 });
    expect(r.onsetByMed).toEqual({ quick: { n: 2, medianMs: 50 * 60_000 } });
    expect(r.relief).toEqual({ n: 2, medianMs: 210 * 60_000 });
    expect(r.walk).toEqual({ n: 2, avgMin: 15 });
    expect(r.sleep).toEqual({ good: 1, ok: 0, bad: 1 });
    expect(r.noBowelDays).toBe(1);
    expect(r.dizzyDays).toBe(1);
    expect(r.fallDays).toBe(0);

    const lines = summaryLines(r, MEDS);
    expect(lines[0]).toBe('27 December 2026 to 30 December 2026. Entries on 2 days of 4.');
    expect(lines).toContain('Slow One: logged 2 times, about 1 a day on the days with entries.');
    expect(lines).toContain('Quick One: logged 3 times, about 1.5 a day on the days with entries.');
    expect(lines).toContain('Pain scores: 3 logged. Average 5, lowest 3, highest 7.');
    expect(lines).toContain('After Quick One, relief usually started in about 50 min (marked 2 times).');
    expect(lines).toContain('Relief usually lasted about 3 h 30 min (marked 2 times).');
    expect(lines).toContain('Walking: about 15 minutes a day, on the 2 days it was recorded.');
    expect(lines).toContain('Sleep: good on 1, OK on 0, bad on 1 of 2 nights recorded.');
    expect(lines).toContain('Bowels not opened on 1 day.');
    expect(lines).toContain('Dizzy or drowsy on 1 day.');
    expect(lines.some((l) => l.includes('fall'))).toBe(false);
  });

  it('says so when nothing was logged', () => {
    const r = summariseRange(['2026-12-01', '2026-12-02'], events, checks, TZ);
    expect(summaryLines(r, MEDS)).toEqual([
      '1 December 2026 to 2 December 2026. Entries on 0 days of 2.',
      'Nothing was logged in this time.',
    ]);
  });
});
