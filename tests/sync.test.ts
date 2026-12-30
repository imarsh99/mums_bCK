// How a device and the family's record are kept in step. Each "device" here is a store
// with its own sync engine and its own storage, talking to one stand-in record.

import { beforeEach, describe, expect, it } from 'vitest';
import { FakeRecord } from '../src/hosted/fake';
import type { Change } from '../src/lib/changes';
import { Store, type Seed } from '../src/lib/store';
import { BackendError, PULL_OVERLAP_MS, Sync, type Backend } from '../src/lib/sync';
import type { LogEvent, Medicine } from '../src/lib/types';

const SEED: Seed = {
  appName: 'Test Diary',
  timeZone: 'Australia/Perth',
  people: [
    { id: 'a', label: 'Alex' },
    { id: 'b', label: 'Sam' },
  ],
  medicines: [],
  appointments: [],
};

const SLOW: Medicine = { id: 'slow', name: 'Slow One', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, order: 1 };
const QUICK: Medicine = { id: 'quick', name: 'Quick One', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, order: 2 };

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

let clock = Date.parse('2026-12-30T02:00:00Z');
let record: FakeRecord;

interface Device {
  store: Store;
  sync: Sync;
  storage: MemoryStorage;
}

/** A device, or the same device opened again when it is handed the storage it had before. */
function device(opts: { storage?: MemoryStorage; backend?: Backend; userId?: string } = {}): Device {
  const storage = opts.storage ?? new MemoryStorage();
  const link: { sync: Sync | null } = { sync: null };
  const store = new Store(SEED, {
    storage,
    storageKey: 'record',
    now: () => clock,
    onChange: (c) => link.sync?.note(c),
  });
  const backend = opts.backend ?? record.backendFor(() => opts.userId ?? 'mum');
  const sync = new Sync(store, backend, { storage, storageKey: 'sync', now: () => clock, timers: false });
  link.sync = sync;
  return { store, sync, storage };
}

function eventsOf(d: Device): LogEvent[] {
  return d.store.getState().events;
}

beforeEach(() => {
  clock = Date.parse('2026-12-30T02:00:00Z');
  record = new FakeRecord({
    household: { appName: 'Test Diary', timeZone: 'Australia/Perth', people: SEED.people, helper: 'Jo' },
    logins: [
      { id: 'mum', email: 'mum@example.org', password: 'x', member: true },
      { id: 'dad', email: 'dad@example.org', password: 'x', member: true },
      { id: 'gone', email: 'gone@example.org', password: 'x', member: false },
    ],
  });
  record.put({ table: 'medicines', id: SLOW.id, row: SLOW });
  record.put({ table: 'medicines', id: QUICK.id, row: QUICK });
});

describe('keeping a device in step with the record', () => {
  it('brings the whole record to a device that has never seen it', async () => {
    record.put({ table: 'events', id: 'e1', row: { id: 'e1', type: 'pain', score: 6, at: '2026-12-29T23:00:00.000Z', by: 'a' } });
    record.put({ table: 'appointments', id: 'ap', row: { id: 'ap', title: 'A Specialist', when: 'February', note: '' } });
    record.put({ table: 'checks', id: '2026-12-29', row: { walkMin: 10, sleep: 'ok' } });

    const phone = device();
    expect(phone.sync.getState()).toMatchObject({ opened: false, pending: 0, lastSynced: null });
    await phone.sync.syncNow();

    const state = phone.store.getState();
    expect(state.medicines.map((m) => m.name)).toEqual(['Slow One', 'Quick One']);
    expect(state.events).toEqual([{ id: 'e1', type: 'pain', score: 6, at: '2026-12-29T23:00:00.000Z', by: 'a' }]);
    expect(state.appointments).toHaveLength(1);
    expect(state.checks['2026-12-29']).toEqual({ walkMin: 10, sleep: 'ok' });
    expect(phone.sync.getState()).toMatchObject({ opened: true, pending: 0, trouble: null, lastSynced: clock });
  });

  it('sends what is logged here, and a second device then shows it', async () => {
    const phone = device();
    const tablet = device({ userId: 'dad' });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();

    const dose = phone.store.addEvent({ type: 'dose', medId: 'quick' });
    expect(phone.sync.getState().pending).toBe(1);
    expect(record.kept('events')).toHaveLength(0);

    await phone.sync.syncNow();
    expect(phone.sync.getState().pending).toBe(0);
    expect(record.get('events', dose.id)?.row).toEqual(dose);

    await tablet.sync.syncNow();
    expect(eventsOf(tablet)).toEqual([dose]);
  });

  it('keeps a change on the device while the record cannot be reached, even if the app is closed, and sends it later', async () => {
    const phone = device();
    await phone.sync.syncNow();
    record.online = false;

    const pain = phone.store.addEvent({ type: 'pain', score: 7 });
    await phone.sync.syncNow();
    expect(phone.sync.getState()).toMatchObject({ pending: 1, trouble: 'offline' });
    expect(record.kept('events')).toHaveLength(0);

    // The app is closed and opened again, still with no connection.
    const reopened = device({ storage: phone.storage });
    expect(eventsOf(reopened)).toEqual([pain]);
    expect(reopened.sync.getState()).toMatchObject({ pending: 1, opened: true });

    record.online = true;
    await reopened.sync.syncNow();
    expect(reopened.sync.getState()).toMatchObject({ pending: 0, trouble: null });
    expect(record.get('events', pain.id)?.row).toEqual(pain);
  });

  it('takes a removed entry away on every device, and an undo brings it back', async () => {
    const phone = device();
    const tablet = device({ userId: 'dad' });
    await phone.sync.syncNow();
    const note = phone.store.addEvent({ type: 'note', text: 'A bad night.' });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();
    expect(eventsOf(tablet)).toHaveLength(1);

    tablet.store.removeEvent(note.id);
    await tablet.sync.syncNow();
    expect(record.get('events', note.id)?.row).toBeNull();
    await phone.sync.syncNow();
    expect(eventsOf(phone)).toHaveLength(0);

    tablet.store.restoreEvent(note);
    await tablet.sync.syncNow();
    await phone.sync.syncNow();
    expect(eventsOf(phone)).toEqual([note]);
  });

  it('lets the last change the record hears stand when two devices change the same entry', async () => {
    const phone = device();
    const tablet = device({ userId: 'dad' });
    await phone.sync.syncNow();
    const pain = phone.store.addEvent({ type: 'pain', score: 5 });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();

    tablet.store.setEventTime(pain.id, '2026-12-30T01:00:00.000Z');
    await tablet.sync.syncNow();
    phone.store.setEventTime(pain.id, '2026-12-30T01:30:00.000Z');
    await phone.sync.syncNow();

    expect(eventsOf(phone)[0]?.at).toBe('2026-12-30T01:30:00.000Z');
    await tablet.sync.syncNow();
    expect(eventsOf(tablet)[0]?.at).toBe('2026-12-30T01:30:00.000Z');
  });

  it('does not let older news from the record undo a change made here while it was being read', async () => {
    const phone = device();
    await phone.sync.syncNow();
    const pain = phone.store.addEvent({ type: 'pain', score: 5 });
    await phone.sync.syncNow();

    // The person changes the entry at the very moment the record is answering.
    const real = record.backendFor(() => 'mum');
    const slow: Backend = {
      push: (changes) => real.push(changes),
      pull: async (since) => {
        const answer = await real.pull(since);
        if (eventsOf(late)[0]?.at !== '2026-12-30T01:45:00.000Z') late.store.setEventTime(pain.id, '2026-12-30T01:45:00.000Z');
        return answer;
      },
    };
    const late = device({ storage: phone.storage, backend: slow });
    await late.sync.syncNow();

    expect(eventsOf(late)[0]?.at).toBe('2026-12-30T01:45:00.000Z');
    expect(record.get('events', pain.id)?.row).toMatchObject({ at: '2026-12-30T01:45:00.000Z' });
    expect(late.sync.getState().pending).toBe(0);
  });

  it('sends a new medicine before the dose that points to it', async () => {
    const phone = device();
    await phone.sync.syncNow();
    const dose = phone.store.addEvent({ type: 'dose', medId: 'slow' });
    const med = phone.store.saveMedicine({ name: 'New One', role: 'regular', shape: 'capsule', tone: 'harbour', dose: '', archived: false });
    const second = phone.store.addEvent({ type: 'dose', medId: med.id });

    await phone.sync.syncNow();
    expect(phone.sync.getState()).toMatchObject({ pending: 0, refused: 0 });
    expect(record.get('medicines', med.id)?.row).toMatchObject({ name: 'New One' });
    expect(record.kept('events').map((c) => c.id).sort()).toEqual([dose.id, second.id].sort());
  });

  it('sets aside a change the record refuses, says so, and still saves the rest', async () => {
    const phone = device();
    await phone.sync.syncNow();
    record.refuse = (c) => (c.table === 'events' && c.row?.type === 'note' ? 'not allowed here' : null);

    const note = phone.store.addEvent({ type: 'note', text: 'Refused.' });
    const pain = phone.store.addEvent({ type: 'pain', score: 3 });
    await phone.sync.syncNow();

    expect(phone.sync.getState()).toMatchObject({ pending: 0, refused: 1, trouble: null });
    expect(record.get('events', pain.id)?.row).toEqual(pain);
    expect(record.get('events', note.id)).toBeUndefined();
    expect(eventsOf(phone).map((e) => e.id)).toContain(note.id);

    // It is not sent again and again, and news from the record does not wipe it.
    const pushes = record.pushes;
    await phone.sync.syncNow();
    expect(record.pushes).toBe(pushes);
    expect(eventsOf(phone).map((e) => e.id)).toContain(note.id);

    // Changing the entry gives it another go.
    record.refuse = null;
    phone.store.setEventTime(note.id, '2026-12-30T01:00:00.000Z');
    await phone.sync.syncNow();
    expect(phone.sync.getState()).toMatchObject({ pending: 0, refused: 0 });
    expect(record.get('events', note.id)?.row).toMatchObject({ text: 'Refused.' });
  });

  it('clears an end of day check on every device when every answer is cleared', async () => {
    const phone = device();
    const tablet = device({ userId: 'dad' });
    await phone.sync.syncNow();
    phone.store.setCheck('2026-12-30', { walkMin: 20, fall: false });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();
    expect(tablet.store.getState().checks['2026-12-30']).toEqual({ walkMin: 20, fall: false });

    phone.store.setCheck('2026-12-30', { walkMin: undefined, fall: undefined });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();
    expect(tablet.store.getState().checks['2026-12-30']).toBeUndefined();
  });

  it('shares a changed medicine and a removed appointment', async () => {
    const phone = device();
    const tablet = device({ userId: 'dad' });
    record.put({ table: 'appointments', id: 'ap', row: { id: 'ap', title: 'A Specialist', when: 'February', note: '' } });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();

    phone.store.saveMedicine({ ...SLOW, name: 'Slow One 50', dose: 'One tablet twice a day' });
    phone.store.removeAppointment('ap');
    await phone.sync.syncNow();
    await tablet.sync.syncNow();

    expect(tablet.store.getState().medicines.find((m) => m.id === 'slow')).toMatchObject({
      name: 'Slow One 50',
      dose: 'One tablet twice a day',
      order: 1,
    });
    expect(tablet.store.getState().appointments).toEqual([]);

    // Undo on the phone puts the same appointment back, not a copy.
    phone.store.saveAppointment({ id: 'ap', title: 'A Specialist', when: 'February', note: '' });
    await phone.sync.syncNow();
    await tablet.sync.syncNow();
    expect(tablet.store.getState().appointments).toEqual([{ id: 'ap', title: 'A Specialist', when: 'February', note: '' }]);
    expect(record.kept('appointments')).toHaveLength(1);
  });

  it('asks only for what changed since last time, going back a little to be sure', async () => {
    const asked: (number | null)[] = [];
    const real = record.backendFor(() => 'mum');
    const watching: Backend = {
      push: (changes) => real.push(changes),
      pull: (since) => {
        asked.push(since);
        return real.pull(since);
      },
    };
    const phone = device({ backend: watching });
    await phone.sync.syncNow();
    const newest = record.clock;
    await phone.sync.syncNow();
    expect(asked).toEqual([null, newest - PULL_OVERLAP_MS]);

    // Reading the same rows twice changes nothing.
    expect(phone.store.getState().medicines).toHaveLength(2);
  });

  it('runs one round at a time, and a change made during a round goes in the next', async () => {
    const real = record.backendFor(() => 'mum');
    let inFlight = 0;
    let most = 0;
    let release: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let first = true;
    const gated: Backend = {
      push: (changes) => real.push(changes),
      pull: async (since) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        if (first) {
          first = false;
          await gate;
        }
        const answer = await real.pull(since);
        inFlight -= 1;
        return answer;
      },
    };
    const phone = device({ backend: gated });
    const one = phone.sync.syncNow();
    const pain = phone.store.addEvent({ type: 'pain', score: 2 });
    const two = phone.sync.syncNow();
    (release as (() => void) | null)?.();
    await Promise.all([one, two]);

    expect(most).toBe(1);
    expect(record.get('events', pain.id)?.row).toEqual(pain);
    expect(phone.sync.getState()).toMatchObject({ pending: 0, busy: false });
  });

  it('stops, and says why, when the login is no longer part of the family', async () => {
    const phone = device({ userId: 'gone' });
    phone.store.addEvent({ type: 'pain', score: 4 });
    await phone.sync.syncNow();
    expect(phone.sync.getState()).toMatchObject({ trouble: 'not-allowed', pending: 1 });
    expect(record.kept('events')).toHaveLength(0);
  });

  it('reports any other failure as a fault and keeps the change', async () => {
    const broken: Backend = {
      push: async () => {
        throw new Error('boom');
      },
      pull: async () => {
        throw new BackendError('signed-out');
      },
    };
    const phone = device({ backend: broken });
    phone.store.addEvent({ type: 'pain', score: 4 });
    await phone.sync.syncNow();
    expect(phone.sync.getState()).toMatchObject({ trouble: 'fault', pending: 1 });

    const quiet = device({ backend: broken });
    await quiet.sync.syncNow();
    expect(quiet.sync.getState().trouble).toBe('signed-out');
  });

  it('never sends the invented sample entries', async () => {
    const phone = device();
    const sample: Change = { table: 'events', id: 's1', row: { id: 's1', type: 'pain', score: 5, at: '2026-12-30T00:00:00.000Z', by: 'a', sample: true } };
    phone.sync.note(sample);
    expect(phone.sync.getState().pending).toBe(0);
  });

  it('forgets what it kept on the device when asked', async () => {
    const phone = device();
    await phone.sync.syncNow();
    record.online = false;
    phone.store.addEvent({ type: 'pain', score: 4 });
    expect(phone.storage.getItem('sync')).toContain('pain');
    phone.sync.forget();
    expect(phone.storage.getItem('sync')).toBeNull();
    expect(phone.sync.getState()).toMatchObject({ pending: 0, lastSynced: null });
  });

  it('reads the whole record again if the device loses its copy but not its waiting changes', async () => {
    const phone = device();
    await phone.sync.syncNow();
    record.online = false;
    const pain = phone.store.addEvent({ type: 'pain', score: 4 });
    await phone.sync.syncNow();
    // Much later, on the record's clock, something else changes.
    record.clock += 60 * 60_000;
    record.online = true;
    record.put({ table: 'events', id: 'other', row: { id: 'other', type: 'pain', score: 1, at: '2026-12-30T01:00:00.000Z', by: 'b' } });

    // The copy of the record is lost. The list of waiting changes is not.
    phone.storage.removeItem('record');
    const again = device({ storage: phone.storage });
    expect(again.sync.getState()).toMatchObject({ opened: false, pending: 1 });
    expect(again.store.getState().medicines).toEqual([]);

    await again.sync.syncNow();
    expect(again.store.getState().medicines.map((m) => m.name)).toEqual(['Slow One', 'Quick One']);
    expect(again.store.getState().events.map((e) => e.id).sort()).toEqual(['other', pain.id].sort());
    expect(record.get('events', pain.id)?.row).toEqual(pain);
    expect(again.sync.getState()).toMatchObject({ opened: true, pending: 0 });
  });

  it('keeps how far it has read with the copy itself, and reads only what is new after a restart', async () => {
    const asked: (number | null)[] = [];
    const real = record.backendFor(() => 'mum');
    const watching: Backend = {
      push: (changes) => real.push(changes),
      pull: (since) => {
        asked.push(since);
        return real.pull(since);
      },
    };
    const phone = device({ backend: watching });
    await phone.sync.syncNow();
    const reopened = device({ storage: phone.storage, backend: watching });
    expect(reopened.sync.getState().opened).toBe(true);
    await reopened.sync.syncNow();
    expect(asked).toEqual([null, record.clock - PULL_OVERLAP_MS]);
  });
});
