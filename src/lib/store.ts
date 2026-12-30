// Where the app keeps its entries. This first store saves on the device.
// The hosted app will swap in one that saves to the family's own database
// behind a login, with the same methods, so no screen has to change.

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
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;

  constructor(seed: Seed, opts: StoreOptions = {}) {
    this.seed = seed;
    this.storage = opts.storage ?? null;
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
      },
    };
  }

  private read(): AppData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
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
        this.storage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // The device would not save. The entry still shows for as long as the page stays open.
      }
    }
    for (const listener of this.listeners) listener();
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
    return event;
  }

  /** Puts back an entry that was just removed. */
  restoreEvent(event: LogEvent): void {
    if (this.state.events.some((e) => e.id === event.id)) return;
    this.commit({ ...this.state, events: [...this.state.events, event] });
  }

  removeEvent(id: string): void {
    this.commit({ ...this.state, events: this.state.events.filter((e) => e.id !== id) });
  }

  setEventTime(id: string, at: string): void {
    this.commit({ ...this.state, events: this.state.events.map((e) => (e.id === id ? { ...e, at } : e)) });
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
  }

  saveMedicine(med: Omit<Medicine, 'id' | 'order'> & { id?: string }): Medicine {
    const existing = med.id ? this.state.medicines.find((m) => m.id === med.id) : undefined;
    if (existing) {
      const updated: Medicine = { ...existing, ...med, id: existing.id, order: existing.order };
      this.commit({ ...this.state, medicines: this.state.medicines.map((m) => (m.id === existing.id ? updated : m)) });
      return updated;
    }
    const order = this.state.medicines.reduce((max, m) => Math.max(max, m.order), 0) + 1;
    const created: Medicine = { ...med, id: uid(), order };
    this.commit({ ...this.state, medicines: [...this.state.medicines, created] });
    return created;
  }

  saveAppointment(a: Omit<Appointment, 'id'> & { id?: string }): void {
    const id = a.id;
    if (id && this.state.appointments.some((x) => x.id === id)) {
      this.commit({
        ...this.state,
        appointments: this.state.appointments.map((x) => (x.id === id ? { ...a, id } : x)),
      });
      return;
    }
    this.commit({ ...this.state, appointments: [...this.state.appointments, { ...a, id: uid() }] });
  }

  removeAppointment(id: string): void {
    this.commit({ ...this.state, appointments: this.state.appointments.filter((a) => a.id !== id) });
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
