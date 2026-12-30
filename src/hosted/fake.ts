// A stand-in for the family's record that lives in memory. The tests drive the hosted
// app through it, and the preview build uses it to show the signed-in screens without a
// real login. It follows the real record's rules where the app can tell the difference:
// a login that is not a member reads nothing and may write nothing, a dose must point to
// a medicine on the list, and the record stamps each change with its own clock.

import { keyOf, type Change } from '../lib/changes';
import { BackendError, type Backend, type Pulled, type Refusal } from '../lib/sync';
import type { Library } from '../lib/types';
import type { Household, Opened, Service, SessionUser, SignInOutcome } from './service';

export interface FakeLogin {
  id: string;
  email: string;
  password: string;
  member: boolean;
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export class FakeRecord {
  /** The record's own clock. Each change takes the next tick. */
  clock = 1_800_000_000_000;
  online = true;
  household: Household | null;
  library: Library;
  logins: FakeLogin[];
  /** Lets a test make the record refuse a change, as a database rule would. */
  refuse: ((change: Change) => string | null) | null = null;
  pushes = 0;
  pulls = 0;
  private readonly rows = new Map<string, { change: Change; at: number }>();

  constructor(init: { household: Household | null; library?: Library; logins?: FakeLogin[] }) {
    this.household = init.household;
    this.library = init.library ?? { groups: [], articles: [] };
    this.logins = init.logins ?? [];
  }

  /** Writes a change the way the record's owner would, with no login. */
  put(change: Change): void {
    this.clock += 1;
    this.rows.set(keyOf(change), { change: copy(change), at: this.clock });
  }

  /** What the record holds for one thing, or undefined if it has never heard of it. */
  get(table: Change['table'], id: string): Change | undefined {
    return this.rows.get(keyOf({ table, id }))?.change;
  }

  /** Everything the record holds that has not been removed. */
  kept(table: Change['table']): Change[] {
    return [...this.rows.values()].map((r) => r.change).filter((c) => c.table === table && c.row !== null);
  }

  isMember(userId: string): boolean {
    return this.logins.some((l) => l.id === userId && l.member);
  }

  backendFor(userId: () => string | null): Backend {
    const member = (): boolean => {
      const id = userId();
      return id !== null && this.isMember(id);
    };
    return {
      pull: async (sinceMs): Promise<Pulled> => {
        this.pulls += 1;
        if (!this.online) throw new BackendError('offline');
        if (userId() === null) throw new BackendError('signed-out');
        if (!member()) return { changes: [], newest: null };
        const found = [...this.rows.values()]
          .filter((r) => sinceMs === null || r.at > sinceMs)
          .sort((a, b) => a.at - b.at);
        return {
          changes: found.map((r) => copy(r.change)),
          newest: found.length > 0 ? Math.max(...found.map((r) => r.at)) : null,
        };
      },
      push: async (changes): Promise<Refusal[]> => {
        this.pushes += 1;
        if (!this.online) throw new BackendError('offline');
        if (userId() === null) throw new BackendError('signed-out');
        if (!member()) throw new BackendError('not-allowed');
        const refusals: Refusal[] = [];
        for (const change of changes) {
          let reason = this.refuse?.(change) ?? null;
          if (
            !reason &&
            change.table === 'events' &&
            change.row?.type === 'dose' &&
            !this.rows.has(keyOf({ table: 'medicines', id: change.row.medId }))
          ) {
            reason = '23503: the medicine is not on the list';
          }
          if (reason) refusals.push({ table: change.table, id: change.id, reason });
          else this.put(change);
        }
        return refusals;
      },
    };
  }
}

/** One device's view of the record. Hand two of these the same record to stand for two phones. */
export class FakeService implements Service {
  readonly backend: Backend;
  private user: SessionUser | null;
  private readonly listeners = new Set<(user: SessionUser | null) => void>();

  constructor(
    private readonly record: FakeRecord,
    signedInAs: SessionUser | null = null,
  ) {
    this.user = signedInAs;
    this.backend = record.backendFor(() => this.user?.id ?? null);
  }

  async currentUser(): Promise<SessionUser | null> {
    return this.user;
  }

  onUserChange(listener: (user: SessionUser | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async signIn(email: string, password: string): Promise<SignInOutcome> {
    if (!this.record.online) return { ok: false, reason: 'offline' };
    const login = this.record.logins.find((l) => l.email.toLowerCase() === email.trim().toLowerCase());
    if (!login || login.password !== password) return { ok: false, reason: 'wrong' };
    this.user = { id: login.id, email: login.email };
    this.tell();
    return { ok: true, user: this.user };
  }

  async signOut(): Promise<void> {
    this.user = null;
    this.tell();
  }

  async open(): Promise<Opened> {
    if (!this.record.online) throw new BackendError('offline');
    const user = this.user;
    if (!user) throw new BackendError('signed-out');
    if (!this.record.isMember(user.id)) return { member: null, household: null };
    return { member: { displayName: null, role: 'family' }, household: copy(this.record.household) };
  }

  async library(): Promise<Library> {
    if (!this.record.online) throw new BackendError('offline');
    const user = this.user;
    if (!user || !this.record.isMember(user.id)) return { groups: [], articles: [] };
    return copy(this.record.library);
  }

  private tell(): void {
    const user = this.user;
    void Promise.resolve().then(() => {
      for (const listener of this.listeners) listener(user);
    });
  }
}
