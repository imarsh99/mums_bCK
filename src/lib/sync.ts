// Keeps this device's store in step with the family's record.
//
// The store is what the screens read and write, at once and without waiting. This engine
// carries what changed here to the record, and brings back what changed on other devices.
// A change that has not reached the record yet waits in a list kept on the device, so
// closing the app or losing the connection does not lose it. The engine never says a
// change is saved until the record has taken it.
//
// One round is: send what is waiting, then ask the record for everything changed since
// the last round. Rounds never overlap. If two devices change the same entry, the one
// the record hears last stands.

import { isSample, keyOf, TABLE_ORDER, type Change, type Table } from './changes';
import type { Store } from './store';

/** Why a round could not finish. */
export type Trouble =
  /** The record could not be reached. Worth trying again. */
  | 'offline'
  /** The login has ended. The person has to sign in again. */
  | 'signed-out'
  /** The login is no longer part of the family's record. */
  | 'not-allowed'
  /** Something else went wrong. */
  | 'fault';

export class BackendError extends Error {
  readonly kind: Trouble;
  constructor(kind: Trouble, message: string = kind) {
    super(message);
    this.name = 'BackendError';
    this.kind = kind;
  }
}

/** A change the record would not take, with its reason. */
export interface Refusal {
  table: Table;
  id: string;
  reason: string;
}

export interface Pulled {
  changes: Change[];
  /** The time, on the record's own clock, of the newest change it sent. Null if it sent none. */
  newest: number | null;
}

export interface Backend {
  /** Everything changed after the given time on the record's clock, or everything. */
  pull(sinceMs: number | null): Promise<Pulled>;
  /** Saves these changes. Resolves with the ones the record refused; throws if it could not be reached. */
  push(changes: readonly Change[]): Promise<Refusal[]>;
}

export interface SyncState {
  /** Changes made here that the record does not have yet. */
  pending: number;
  /** Changes the record would not take. They stay on this device. */
  refused: number;
  /** When this device last matched the record, on this device's clock. */
  lastSynced: number | null;
  trouble: Trouble | null;
  busy: boolean;
  /** False until the record has been read on this device at least once. */
  opened: boolean;
}

export interface SyncOptions {
  storage?: Storage | null;
  storageKey?: string;
  now?: () => number;
  /** How often to ask the record for news while the app is on screen. */
  pollMs?: number;
  /** False in tests, which run each round by hand. */
  timers?: boolean;
}

interface Waiting {
  change: Change;
  seq: number;
  refused?: string;
}

/**
 * What the engine keeps on the device: the changes waiting to be sent. How far the
 * device's copy has been read is kept by the store, with the copy itself, so losing one
 * without the other cannot leave a copy that looks complete and is not.
 */
interface Saved {
  version: 1;
  waiting: Waiting[];
  lastSynced: number | null;
}

/**
 * Each round asks again for the last two minutes before the newest change it has seen.
 * A change being saved on another device at the moment of asking can carry a slightly
 * earlier time than one already seen, and would otherwise be missed for good.
 */
export const PULL_OVERLAP_MS = 120_000;
const SEND_DELAY_MS = 300;
const RETRY_FIRST_MS = 5_000;
const RETRY_MAX_MS = 60_000;

function isSaved(v: unknown): v is Saved {
  if (typeof v !== 'object' || v === null) return false;
  const s = v as Partial<Saved>;
  return s.version === 1 && Array.isArray(s.waiting);
}

export class Sync {
  private readonly store: Store;
  private readonly backend: Backend;
  private readonly storage: Storage | null;
  private readonly storageKey: string;
  private readonly now: () => number;
  private readonly pollMs: number;
  private readonly timers: boolean;

  private readonly waiting = new Map<string, Waiting>();
  private lastSynced: number | null = null;
  private trouble: Trouble | null = null;
  private busy = false;
  private seq = 0;
  private failures = 0;
  private again = false;
  private running: Promise<void> | null = null;
  private timer: number | undefined;
  private started = false;
  private state: SyncState;
  private readonly listeners = new Set<() => void>();

  constructor(store: Store, backend: Backend, opts: SyncOptions = {}) {
    this.store = store;
    this.backend = backend;
    this.storage = opts.storage ?? null;
    this.storageKey = opts.storageKey ?? 'mums-back:sync';
    this.now = opts.now ?? (() => Date.now());
    this.pollMs = opts.pollMs ?? 45_000;
    this.timers = opts.timers ?? true;
    this.load();
    this.state = this.snapshot();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): SyncState => this.state;

  /** Called by the store for every change made on this device. */
  note = (change: Change): void => {
    if (isSample(change)) return;
    this.seq += 1;
    this.waiting.set(keyOf(change), { change, seq: this.seq });
    this.save();
    this.publish();
    // A change made while a round is under way goes in the round straight after it.
    if (this.running) this.again = true;
    else this.soon(SEND_DELAY_MS);
  };

  /** Begins keeping in step: a round now, then whenever something changes or time passes. */
  start(): void {
    if (this.started) return;
    this.started = true;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.wake);
      document.addEventListener('visibilitychange', this.wake);
    }
    this.soon(0);
  }

  stop(): void {
    this.started = false;
    this.clearTimer();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.wake);
      document.removeEventListener('visibilitychange', this.wake);
    }
  }

  /** Forgets what this engine kept on the device. For signing out. */
  forget(): void {
    this.waiting.clear();
    this.lastSynced = null;
    try {
      this.storage?.removeItem(this.storageKey);
    } catch {
      // Nothing was kept, so there is nothing to forget.
    }
    this.publish();
  }

  /** Runs a round now. If one is under way, waits for it and then runs another. */
  syncNow(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.clearTimer();
    this.running = (async () => {
      try {
        do {
          this.again = false;
          await this.round();
        } while (this.again && this.trouble === null);
      } finally {
        this.running = null;
        this.plan();
      }
    })();
    return this.running;
  }

  private wake = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.soon(0);
  };

  private async round(): Promise<void> {
    this.busy = true;
    this.publish();
    try {
      // When the device itself says it has no network, there is no point in asking.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new BackendError('offline');
      const batch = [...this.waiting.values()]
        .filter((w) => w.refused === undefined)
        .sort(
          (a, b) =>
            TABLE_ORDER.indexOf(a.change.table) - TABLE_ORDER.indexOf(b.change.table) || a.seq - b.seq,
        );
      if (batch.length > 0) {
        const refusals = await this.backend.push(batch.map((w) => w.change));
        const reasons = new Map(refusals.map((r) => [keyOf(r), r.reason]));
        for (const sent of batch) {
          const key = keyOf(sent.change);
          const current = this.waiting.get(key);
          // Changed again while it was being sent: the newer change is still waiting.
          if (!current || current.seq !== sent.seq) continue;
          const reason = reasons.get(key);
          if (reason === undefined) this.waiting.delete(key);
          else this.waiting.set(key, { ...current, refused: reason });
        }
        this.save();
      }

      const before = this.store.syncCursor()?.cursor ?? null;
      const since = before === null ? null : Math.max(0, before - PULL_OVERLAP_MS);
      const pulled = await this.backend.pull(since);
      const cursor = pulled.newest === null ? before : Math.max(before ?? 0, pulled.newest);
      // Whatever is still waiting here is newer than what the record just sent.
      this.store.applyRemote(
        pulled.changes.filter((c) => !this.waiting.has(keyOf(c))),
        cursor,
      );
      this.lastSynced = this.now();
      this.trouble = null;
      this.failures = 0;
    } catch (err) {
      this.trouble = err instanceof BackendError ? err.kind : 'fault';
      this.failures += 1;
    } finally {
      this.busy = false;
      this.save();
      this.publish();
    }
  }

  /** Decides when the next round should be. */
  private plan(): void {
    if (!this.started || !this.timers) return;
    if (this.trouble === 'signed-out' || this.trouble === 'not-allowed') return;
    if (this.trouble !== null) {
      this.soon(Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** Math.max(0, this.failures - 1)));
      return;
    }
    if ([...this.waiting.values()].some((w) => w.refused === undefined)) {
      this.soon(SEND_DELAY_MS);
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.soon(this.pollMs);
  }

  private soon(ms: number): void {
    if (!this.started || !this.timers || typeof window === 'undefined') return;
    this.clearTimer();
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      void this.syncNow();
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer !== undefined && typeof window !== 'undefined') window.clearTimeout(this.timer);
    this.timer = undefined;
  }

  private snapshot(): SyncState {
    let refused = 0;
    for (const w of this.waiting.values()) if (w.refused !== undefined) refused += 1;
    return {
      pending: this.waiting.size - refused,
      refused,
      lastSynced: this.lastSynced,
      trouble: this.trouble,
      busy: this.busy,
      opened: this.store.syncCursor() !== null,
    };
  }

  private publish(): void {
    this.state = this.snapshot();
    for (const listener of this.listeners) listener();
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const saved: unknown = JSON.parse(raw);
      if (!isSaved(saved)) return;
      for (const w of saved.waiting) {
        this.waiting.set(keyOf(w.change), w);
        this.seq = Math.max(this.seq, w.seq);
      }
      this.lastSynced = saved.lastSynced ?? null;
      // What was waiting when the app was last closed belongs on screen as well.
      this.store.applyRemote([...this.waiting.values()].map((w) => w.change));
    } catch {
      // What was kept could not be read. The record itself still holds everything that reached it.
    }
  }

  private save(): void {
    if (!this.storage) return;
    const saved: Saved = {
      version: 1,
      waiting: [...this.waiting.values()],
      lastSynced: this.lastSynced,
    };
    try {
      this.storage.setItem(this.storageKey, JSON.stringify(saved));
    } catch {
      // The device would not keep it. The change is still sent for as long as the app stays open.
    }
  }
}
