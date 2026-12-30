// The wording of every column: what the app writes to the database, and how it reads
// what comes back. A row is written the way the database returns it (its own way of
// writing a time, nulls where a column is empty) and must read back as what was saved.

import { describe, expect, it } from 'vitest';
import {
  appointmentToRow,
  checkToRow,
  eventToRow,
  medicineToRow,
  readAppointment,
  readArticle,
  readCheck,
  readEvent,
  readHousehold,
  readMedicine,
} from '../src/hosted/rows';
import { failure, whoIsSignedIn } from '../src/hosted/supabase';
import type { Appointment, DailyCheck, LogEvent, Medicine } from '../src/lib/types';

const STAMP = '2026-12-30T13:08:57.520123+00:00';
const STAMP_MS = Date.parse('2026-12-30T13:08:57.520Z');

/** What the database hands back for a row that was just saved. */
function saved(row: Record<string, unknown>, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row, updated_at: STAMP, ...extra };
  if (typeof out.at === 'string') out.at = out.at.replace('.000Z', '+00:00');
  return out;
}

describe('the log', () => {
  const events: LogEvent[] = [
    { id: 'e1', type: 'dose', medId: 'quick', at: '2026-12-30T02:10:00.000Z', by: 'a' },
    { id: 'e2', type: 'pain', score: 0, at: '2026-12-30T02:11:00.000Z', by: 'b' },
    { id: 'e3', type: 'relief', kind: 'wearing_off', at: '2026-12-30T02:12:00.000Z', by: 'a' },
    { id: 'e4', type: 'note', text: 'Slept badly.', at: '2026-12-30T02:13:00.000Z', by: 'a' },
  ];

  it('writes each kind of entry with only its own column filled', () => {
    expect(eventToRow(events[0] as LogEvent)).toEqual({
      id: 'e1', type: 'dose', at: '2026-12-30T02:10:00.000Z', logged_by: 'a',
      medicine_id: 'quick', score: null, relief: null, note: null, removed_at: null,
    });
    expect(eventToRow(events[1] as LogEvent)).toMatchObject({ score: 0, medicine_id: null, relief: null, note: null });
    expect(eventToRow(events[2] as LogEvent)).toMatchObject({ relief: 'wearing_off', medicine_id: null, score: null, note: null });
    expect(eventToRow(events[3] as LogEvent)).toMatchObject({ note: 'Slept badly.', medicine_id: null, score: null, relief: null });
  });

  it('reads back exactly what was saved, with the time in the app\'s own form', () => {
    for (const event of events) {
      const read = readEvent(saved(eventToRow(event)));
      expect(read).toEqual({ change: { table: 'events', id: event.id, row: event }, at: STAMP_MS });
    }
  });

  it('reads a removed entry as removed', () => {
    const read = readEvent(saved(eventToRow(events[0] as LogEvent), { removed_at: STAMP }));
    expect(read?.change).toEqual({ table: 'events', id: 'e1', row: null });
  });

  it('leaves out a row that does not make sense, and never guesses', () => {
    const good = saved(eventToRow(events[1] as LogEvent));
    expect(readEvent({ ...good, score: 11 })).toBeNull();
    expect(readEvent({ ...good, score: null })).toBeNull();
    expect(readEvent({ ...good, type: 'sneeze' })).toBeNull();
    expect(readEvent({ ...good, at: 'yesterday' })).toBeNull();
    expect(readEvent({ ...good, updated_at: null })).toBeNull();
    expect(readEvent({ ...good, id: 7 })).toBeNull();
    expect(readEvent(saved(eventToRow(events[0] as LogEvent), { medicine_id: null }))).toBeNull();
    expect(readEvent(null)).toBeNull();
    expect(readEvent('row')).toBeNull();
  });
});

describe('the end of day check', () => {
  it('saves every answer, and nulls for the ones not given', () => {
    const check: DailyCheck = { walkMin: 0, sleep: 'bad', fall: false };
    expect(checkToRow('2026-12-30', check)).toEqual({
      day: '2026-12-30', walk_min: 0, sleep: 'bad', bowels: null, dizzy: null, fall: false,
    });
    expect(readCheck(saved(checkToRow('2026-12-30', check)))).toEqual({
      change: { table: 'checks', id: '2026-12-30', row: check },
      at: STAMP_MS,
    });
  });

  it('reads a day with every answer cleared as no check at all', () => {
    expect(checkToRow('2026-12-30', null)).toEqual({
      day: '2026-12-30', walk_min: null, sleep: null, bowels: null, dizzy: null, fall: null,
    });
    expect(readCheck(saved(checkToRow('2026-12-30', null)))?.change).toEqual({ table: 'checks', id: '2026-12-30', row: null });
  });

  it('will not read a day that is not a date', () => {
    expect(readCheck(saved({ day: '30 December' }))).toBeNull();
  });
});

describe('medicines and appointments', () => {
  const med: Medicine = { id: 'm1', name: 'Slow One', role: 'regular', shape: 'oblong', tone: 'euc', dose: 'One twice a day', archived: true, order: 3 };
  const appt: Appointment = { id: 'a1', title: 'A Specialist', when: 'Tuesday 9 February', note: 'Bring the summary.' };

  it('reads back a medicine as it was saved', () => {
    expect(medicineToRow(med)).toMatchObject({ sort_order: 3, archived: true });
    expect(readMedicine(saved(medicineToRow(med)))).toEqual({ change: { table: 'medicines', id: 'm1', row: med }, at: STAMP_MS });
  });

  it('will not read a medicine with a mark or colour the app does not have', () => {
    expect(readMedicine(saved({ ...medicineToRow(med), shape: 'star' }))).toBeNull();
    expect(readMedicine(saved({ ...medicineToRow(med), tone: 'red' }))).toBeNull();
    expect(readMedicine(saved({ ...medicineToRow(med), role: 'sometimes' }))).toBeNull();
  });

  it('reads back an appointment, and a removed one as removed', () => {
    expect(readAppointment(saved(appointmentToRow(appt)))).toEqual({ change: { table: 'appointments', id: 'a1', row: appt }, at: STAMP_MS });
    expect(readAppointment(saved(appointmentToRow(appt), { removed_at: STAMP }))?.change.row).toBeNull();
  });
});

describe('the record\'s settings and the library', () => {
  it('reads the household, keeping only people that are whole', () => {
    expect(
      readHousehold({
        app_name: 'Test Diary',
        time_zone: 'Australia/Perth',
        people: [{ id: 'a', label: 'Alex' }, { id: 'b' }, 'Sam', null],
        helper: 'Jo',
      }),
    ).toEqual({ appName: 'Test Diary', timeZone: 'Australia/Perth', people: [{ id: 'a', label: 'Alex' }], helper: 'Jo' });
    expect(readHousehold({ app_name: 'Test Diary' })).toBeNull();
    expect(readHousehold(null)).toBeNull();
  });

  it('reads a library page, and drops a source that is not a web address', () => {
    const page = readArticle({
      slug: 'warning-signs',
      title: 'When To Get Help',
      group_title: 'Start Here',
      sort_order: 2,
      pinned: true,
      urgent: true,
      updated: '2026-12-30',
      summary: 'Call for help.',
      points: ['One', 2, 'Two'],
      detail: 'The detail.',
      sources: [
        { label: 'A Health Site', url: 'https://example.org/signs' },
        { label: 'Not A Link', url: 'javascript:alert(1)' },
        { label: 'No Address' },
      ],
    });
    expect(page).toEqual({
      slug: 'warning-signs',
      title: 'When To Get Help',
      group: 'Start Here',
      order: 2,
      pinned: true,
      urgent: true,
      updated: '2026-12-30',
      summary: 'Call for help.',
      points: ['One', 'Two'],
      detail: 'The detail.',
      sources: [{ label: 'A Health Site', url: 'https://example.org/signs' }],
    });
    expect(readArticle({ slug: 'x' })).toBeNull();
  });
});

describe('what a failed request means', () => {
  it('sorts failures into try again, sign in again, not allowed, and refused', () => {
    expect(failure({ message: 'TypeError: Failed to fetch' }, 0).kind).toBe('offline');
    expect(failure({ message: 'bad gateway' }, 502).kind).toBe('offline');
    expect(failure({ message: 'slow down' }, 429).kind).toBe('offline');
    expect(failure({ code: 'PGRST303', message: 'JWT expired' }, 401).kind).toBe('signed-out');
    expect(failure({ code: '42501', message: 'permission denied for table events' }, 401).kind).toBe('signed-out');
    expect(failure({ code: '42501', message: 'new row violates row-level security policy' }, 403).kind).toBe('not-allowed');
    const refused = failure({ code: '23514', message: 'violates check constraint' }, 400);
    expect(refused.kind).toBe('fault');
    expect(refused.message).toBe('23514: violates check constraint');
  });
});

describe('who is signed in on this device', () => {
  const mum = { id: 'mum-id', email: 'mum@example.org' };

  it('goes by the sign-in library when it can say', () => {
    expect(whoIsSignedIn({ user: mum, unreachable: false }, null)).toEqual(mum);
    expect(whoIsSignedIn({ user: null, unreachable: false }, mum)).toBeNull();
  });

  it('goes by the login the device last saw when the sign-in service cannot be reached, or is slow', () => {
    expect(whoIsSignedIn({ user: null, unreachable: true }, mum)).toEqual(mum);
    expect(whoIsSignedIn(null, mum)).toEqual(mum);
    expect(whoIsSignedIn(null, null)).toBeNull();
  });
});
