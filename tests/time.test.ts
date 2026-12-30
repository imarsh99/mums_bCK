import { describe, expect, it } from 'vitest';
import {
  addDays,
  ago,
  dayKey,
  dayStart,
  formatDay,
  formatTime,
  lastDays,
  relativeDay,
  span,
  timeFieldValue,
  zonedToUtc,
} from '../src/lib/time';

const PERTH = 'Australia/Perth';

describe('days in the home time zone', () => {
  it('puts an instant on the day it falls on in that zone', () => {
    // 5 pm UTC on the 30th is 1 am on the 31st in Perth.
    expect(dayKey('2026-12-30T17:00:00.000Z', PERTH)).toBe('2026-12-31');
    expect(dayKey('2026-12-30T17:00:00.000Z', 'UTC')).toBe('2026-12-30');
    // Just before midnight in Perth stays on the 30th.
    expect(dayKey('2026-12-30T15:59:00.000Z', PERTH)).toBe('2026-12-30');
  });

  it('gives the same day for the same entry from Brisbane or Perth settings only when they agree', () => {
    // 11.30 pm in Perth is 1.30 am the next day in Brisbane.
    const at = '2026-12-30T15:30:00.000Z';
    expect(dayKey(at, PERTH)).toBe('2026-12-30');
    expect(dayKey(at, 'Australia/Brisbane')).toBe('2026-12-31');
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(lastDays('2026-12-30', 3)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30']);
  });

  it('writes a day out', () => {
    expect(formatDay('2026-12-30')).toBe('Wednesday 30 December');
    expect(formatDay('2026-12-30', 'short')).toBe('Wed 30 Dec');
    expect(formatDay('2026-12-30', 'year')).toBe('30 December 2026');
    expect(relativeDay('2026-12-30', '2026-12-30')).toBe('Today');
    expect(relativeDay('2026-12-29', '2026-12-30')).toBe('Yesterday');
    expect(relativeDay('2026-12-25', '2026-12-30')).toBe('Fri 25 Dec');
  });
});

describe('clock times', () => {
  it('writes a time as people say it', () => {
    expect(formatTime('2026-12-30T06:10:00.000Z', PERTH)).toBe('2:10 pm');
    expect(formatTime('2026-12-29T16:00:00.000Z', PERTH)).toBe('12:00 am');
    expect(formatTime('2026-12-30T04:00:00.000Z', PERTH)).toBe('12:00 pm');
    expect(formatTime('2026-12-29T23:05:00.000Z', PERTH)).toBe('7:05 am');
    expect(timeFieldValue('2026-12-30T06:10:00.000Z', PERTH)).toBe('14:10');
  });

  it('turns a wall clock time in the zone back into the right instant', () => {
    expect(zonedToUtc('2026-12-30', 14, 10, PERTH).toISOString()).toBe('2026-12-30T06:10:00.000Z');
    expect(zonedToUtc('2026-12-30', 0, 0, PERTH).toISOString()).toBe('2026-12-29T16:00:00.000Z');
    // A zone with daylight saving in December.
    expect(zonedToUtc('2026-12-30', 14, 10, 'Australia/Sydney').toISOString()).toBe('2026-12-30T03:10:00.000Z');
    // And the same zone in winter.
    expect(zonedToUtc('2026-07-01', 14, 10, 'Australia/Sydney').toISOString()).toBe('2026-07-01T04:10:00.000Z');
    expect(dayStart('2026-12-30', PERTH)).toBe(Date.parse('2026-12-29T16:00:00.000Z'));
  });

  it('goes there and back', () => {
    const at = zonedToUtc('2027-02-14', 9, 45, PERTH);
    expect(dayKey(at, PERTH)).toBe('2027-02-14');
    expect(formatTime(at, PERTH)).toBe('9:45 am');
  });
});

describe('lengths of time', () => {
  it('writes them plainly', () => {
    expect(span(40 * 60_000)).toBe('40 min');
    expect(span(180 * 60_000)).toBe('3 h');
    expect(span(190 * 60_000)).toBe('3 h 10 min');
    expect(span(50 * 3_600_000)).toBe('2 days');
    expect(ago(30_000)).toBe('Just now');
    expect(ago(5 * 60_000)).toBe('5 min ago');
    expect(ago(80 * 60_000)).toBe('1 h 20 min ago');
  });
});
