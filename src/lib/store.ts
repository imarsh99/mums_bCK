// Where the app keeps its entries while it is open, and on the device between visits.
// In the preview that is all there is. In the hosted app the same store is kept in step
// with the family's database by the sync engine: the store tells it what changed here
// (onChange) and takes in what changed elsewhere (applyRemote). No screen knows the difference.

import type { Change } from './changes';
import { makeSample } from './sample';
import { resolveZone } from './time';
import type { AppData, Appointment, DailyCheck, LogEvent, Medicine, Settings } from './types';

/** Do not rename: entries already saved on a device live under this key. */
export const STORAGE_KEY = 'mums-back:v1';

export interface Person {
  id: string;
  label: string;
}

/** What the app is told at start up about whose it is. Kept out of the code. */
export interface Seed {
  appName: string;
  timeZone: string;
  people: Person[];
  medicines: Medicine[];
  appointments: Appointment[];
}

type Without<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type NewEvent = Without<LogEvent, 'id' | 'at' | 'by' | 'sample'> & { at?: string; by?: string };

export interface StoreOptions {
  storage?: Storage | null;
  /** Where on the device this store saves. The hosted app keeps one for each login. */
  storageKey?: string;
  /** Told of every change made here, so it can be sent to the family's record. */
  onChange?: (change: Change) => void;
  /** This device's own settings, used when the device holds nothing yet. */
  settings?: Partial<Settings>;
  /** State handed back by the host after a reload, used when the device holds nothing. */
  saved?: unknown;
  /** Start with the invented sample week when nothing has been saved yet. */
  autoSample?: boolean;
  now?: () => number;
}

function uid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isAppData(v: unknown): v is AppData {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Partial<AppData>;
  return (
    d.version === 1 &&
    Array.isArray(d.medicines) &&
    Array.isArray(d.events) &&
    Array.isArray(d.appointments) &&
    typeof d.checks === 'object' &&
    d.checks !== null &&
    typeof d.settings === 'object' &&
    d.settings !== null
  );
}

export class Store {
  readonly seed: Seed;
  private state: AppData;
  private readonly storage: Storage | null;
  private readonly storageKey: string;
  private readonly onChange: ((change: Change) => void) | null;
  private readonly startSettings: Partial<Settings>;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;

  constructor(seed: Seed, opts: StoreOptions = {}) {
    this.seed = seed;
    this.storage = opts.storage ?? null;
    this.storageKey = opts.storageKey ?? STORAGE_KEY;
    this.onChange = opts.onChange ?? null;
    this.startSettings = opts.settings ?? {};
    this.now = opts.now ?? (() => Date.now());
    const saved = this.read() ?? (isAppData(opts.saved) ? opts.saved : null);
    if (saved) {
      this.state = saved;
    } else {
      const fresh = this.fresh();
      this.state = opts.autoSample ? this.withSample(fresh) : fresh;
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): AppData => this.state;

  /** The time now. Tests hand in a clock of their own. */
  clock(): number {
    return this.now();
  }

  private fresh(): AppData {
    return {
      version: 1,
      medicines: this.seed.medicines.map((m) => ({ ...m })),
      events: [],
      checks: {},
      appointments: this.seed.appointments.map((a) => ({ ...a })),
      settings: {
        person: this.seed.people[0]?.id ?? 'me',
        textSize: 'standard',
        timeZone: this.seed.timeZone,
        ...this.startSettings,
      },
    };
  }

  private read(): AppData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return isAppData(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  private commit(next: AppData): void {
    this.state = next;
    if (this.storage) {
      try {
        this.storage.setItem(this.storageKey, JSON.stringify(next));
      } catch {
        // The device would not save. The entry still shows for as long as the page stays open.
      }
    }
    for (const listener of this.listeners) listener();
  }

  private tell(change: Change): void {
    this.onChange?.(change);
  }

  /** How far this copy has been brought up to date with the family's record. Null if it never has been read from it. */
  syncCursor(): { cursor: number | null } | null {
    return this.state.sync ?? null;
  }

  /**
   * Takes in changes made on another device. Nothing here is told back to onChange:
   * these came from the family's record, so they do not need sending to it.
   *
   * When the changes are the answer to a read of the record, the cursor says how far that
   * read went. It is saved in the same step as the changes, so the two cannot disagree.
   */
  applyRemote(changes: readonly Change[], cursor?: number | null): void {
    const marked = cursor !== undefined && (this.state.sync === undefined || this.state.sync.cursor !== cursor);
    if (changes.length === 0 && !marked) return;
    const medicines = new Map(this.state.medicines.map((m) => [m.id, m]));
    const appointments = new Map(this.state.appointments.map((a) => [a.id, a]));
    const events = new Map(this.state.events.map((e) => [e.id, e]));
    const checks = { ...this.state.checks };
    for (const change of changes) {
      switch (change.table) {
        case 'medicines':
          medicines.set(change.id, change.row);
          break;
        case 'appointments':
          if (change.row) appointments.set(change.id, change.row);
          else appointments.delete(change.id);
          break;
        case 'checks':
          if (change.row && Object.keys(change.row).length > 0) checks[change.id] = change.row;
          else delete checks[change.id];
          break;
        case 'events':
          if (change.row) events.set(change.id, change.row);
          else events.delete(change.id);
          break;
      }
    }
    this.commit({
      ...this.state,
      medicines: [...medicines.values()],
      appointments: [...appointments.values()],
      events: [...events.values()],
      checks,
      ...(cursor !== undefined ? { sync: { cursor } } : {}),
    });
  }

  private withSample(base: AppData): AppData {
    const tz = resolveZone(base.settings.timeZone);
    const sample = makeSample(
      base.medicines,
      this.seed.people.map((p) => p.id),
      tz,
      this.now(),
    );
    const checks = { ...base.checks };
    for (const [day, check] of Object.entries(sample.checks)) {
      if (!checks[day]) checks[day] = check;
    }
    return { ...base, events: [...base.events.filter((e) => !e.sample), ...sample.events], checks };
  }

  addEvent(e: NewEvent): LogEvent {
    const event = {
      ...e,
      id: uid(),
      at: e.at ?? new Date(this.now()).toISOString(),
      by: e.by ?? this.state.settings.person,
    } as LogEvent;
    this.commit({ ...this.state, events: [...this.state.events, event] });
    this.tell({ table: 'events', id: event.id, row: event });
    return event;
  }

  /** Puts back an entry that was just removed. */
  restoreEvent(event: LogEvent): void {
    if (this.state.events.some((e) => e.id === event.id)) return;
    this.commit({ ...this.state, events: [...this.state.events, event] });
    this.tell({ table: 'events', id: event.id, row: event });
  }

  removeEvent(id: string): void {
    if (!this.state.events.some((e) => e.id === id)) return;
    this.commit({ ...this.state, events: this.state.events.filter((e) => e.id !== id) });
    this.tell({ table: 'events', id, row: null });
  }

  setEventTime(id: string, at: string): void {
    const found = this.state.events.find((e) => e.id === id);
    if (!found) return;
    const changed: LogEvent = { ...found, at };
    this.commit({ ...this.state, events: this.state.events.map((e) => (e.id === id ? changed : e)) });
    this.tell({ table: 'events', id, row: changed });
  }

  /** Sets answers on a day's check. An answer given as undefined is cleared. */
  setCheck(day: string, patch: Partial<DailyCheck>): void {
    const merged: DailyCheck = { ...(this.state.checks[day] ?? {}), ...patch };
    const cleaned: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(merged)) {
      if (value !== undefined && key !== 'sample') cleaned[key] = value;
    }
    const checks = { ...this.state.checks };
    if (Object.keys(cleaned).length === 0) delete checks[day];
    else checks[day] = cleaned as DailyCheck;
    this.commit({ ...this.state, checks });
    this.tell({ table: 'checks', id: day, row: checks[day] ?? null });
  }

  saveMedicine(med: Omit<Medicine, 'id' | 'order'> & { id?: string }): Medicine {
    const existing = med.id ? this.state.medicines.find((m) => m.id === med.id) : undefined;
    if (existing) {
      const updated: Medicine = { ...existing, ...med, id: existing.id, order: existing.order };
      this.commit({ ...this.state, medicines: this.state.medicines.map((m) => (m.id === existing.id ? updated : m)) });
      this.tell({ table: 'medicines', id: updated.id, row: updated });
      return updated;
    }
    const order = this.state.medicines.reduce((max, m) => Math.max(max, m.order), 0) + 1;
    const created: Medicine = { ...med, id: uid(), order };
    this.commit({ ...this.state, medicines: [...this.state.medicines, created] });
    this.tell({ table: 'medicines', id: created.id, row: created });
    return created;
  }

  saveAppointment(a: Omit<Appointment, 'id'> & { id?: string }): void {
    const id = a.id;
    if (id && this.state.appointments.some((x) => x.id === id)) {
      const changed: Appointment = { ...a, id };
      this.commit({
        ...this.state,
        appointments: this.state.appointments.map((x) => (x.id === id ? changed : x)),
      });
      this.tell({ table: 'appointments', id, row: changed });
      return;
    }
    // An id handed in with no match is an appointment being put back after a removal.
    const created: Appointment = { ...a, id: id ?? uid() };
    this.commit({ ...this.state, appointments: [...this.state.appointments, created] });
    this.tell({ table: 'appointments', id: created.id, row: created });
  }

  removeAppointment(id: string): void {
    if (!this.state.appointments.some((a) => a.id === id)) return;
    this.commit({ ...this.state, appointments: this.state.appointments.filter((a) => a.id !== id) });
    this.tell({ table: 'appointments', id, row: null });
  }

  setSettings(patch: Partial<Settings>): void {
    this.commit({ ...this.state, settings: { ...this.state.settings, ...patch } });
  }

  hasSample(): boolean {
    return this.state.events.some((e) => e.sample) || Object.values(this.state.checks).some((c) => c.sample);
  }

  loadSample(): void {
    this.commit(this.withSample(this.state));
  }

  clearSample(): void {
    const checks: Record<string, DailyCheck> = {};
    for (const [day, check] of Object.entries(this.state.checks)) {
      if (!check.sample) checks[day] = check;
    }
    this.commit({ ...this.state, events: this.state.events.filter((e) => !e.sample), checks });
  }

  /** Back to the start: the seed's medicines and appointments, and no entries. */
  reset(): void {
    this.commit(this.fresh());
  }

  exportText(): string {
    return JSON.stringify(this.state, null, 2);
  }
}
