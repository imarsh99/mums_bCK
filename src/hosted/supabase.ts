// The real service: the family's record in a Supabase project.
// Everything here is a thin layer. What a login may read or write is decided by the
// database's own rules (supabase/migrations), never by this file.

import { createClient, isAuthRetryableFetchError, type SupabaseClient, type User } from '@supabase/supabase-js';
import { TABLE_ORDER, type Change, type Table } from '../lib/changes';
import { BackendError, type Backend, type Pulled, type Refusal } from '../lib/sync';
import type { Article, Library } from '../lib/types';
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
  type Read,
} from './rows';
import type { Opened, Service, SessionUser, SignInOutcome } from './service';

/** The API hands back at most this many rows at a time, so reading goes page by page. */
const PAGE = 1000;

interface Failure {
  message?: string;
  code?: string;
}

interface Spec {
  /** The table's name in the database. */
  name: string;
  /** The column that names a row. */
  key: string;
  columns: string;
  read: (raw: unknown) => Read | null;
}

const SPECS: Record<Table, Spec> = {
  medicines: {
    name: 'medicines',
    key: 'id',
    columns: 'id, name, role, shape, tone, dose, archived, sort_order, updated_at',
    read: readMedicine,
  },
  appointments: {
    name: 'appointments',
    key: 'id',
    columns: 'id, title, when_text, note, removed_at, updated_at',
    read: readAppointment,
  },
  checks: {
    name: 'daily_checks',
    key: 'day',
    columns: 'day, walk_min, sleep, bowels, dizzy, fall, updated_at',
    read: readCheck,
  },
  events: {
    name: 'events',
    key: 'id',
    columns: 'id, type, at, logged_by, medicine_id, score, relief, note, removed_at, updated_at',
    read: readEvent,
  },
};

/** Sorts a failed request into what the app should do about it. */
export function failure(error: Failure, status: number): BackendError {
  const words = error.message ?? '';
  if (status === 0 || status === 408 || status === 429 || status >= 500) return new BackendError('offline', words);
  if (status === 401 || error.code === 'PGRST301' || error.code === 'PGRST303') return new BackendError('signed-out', words);
  if (status === 403 || error.code === '42501') return new BackendError('not-allowed', words);
  return new BackendError('fault', `${error.code ?? status}: ${words}`);
}

function toUser(user: User | null | undefined): SessionUser | null {
  return user ? { id: user.id, email: user.email ?? '' } : null;
}

/** How long to wait for the sign-in library to say who is signed in before going by what the device remembers. */
const SESSION_WAIT_MS = 4_000;
const REMEMBERED_KEY = 'mums-back:login';

/** What the sign-in library said about who is signed in, or null if it has not answered in time. */
export interface SessionAnswer {
  user: SessionUser | null;
  /** True when it could not say, because the sign-in service could not be reached. */
  unreachable: boolean;
}

/**
 * Who to treat as signed in on this device.
 *
 * A login lasts until someone signs out, but the pass it carries is renewed every hour
 * over the internet. With no connection the renewal fails, and the sign-in library then
 * reports nobody, although the login is still on the device. So when it cannot say, or is
 * slow to say, the app goes by the login it last saw here, and opens what the device kept.
 * The database still refuses everything until the pass has really been renewed.
 */
export function whoIsSignedIn(answer: SessionAnswer | null, remembered: SessionUser | null): SessionUser | null {
  if (answer === null) return remembered;
  if (answer.user) return answer.user;
  return answer.unreachable ? remembered : null;
}

/**
 * Runs a request to the database with a login's pass, and never mistakes a pass that could
 * not be renewed for a login that has ended.
 *
 * The pass lasts an hour and the sign-in library renews it over the internet. If a renewal
 * has just failed for want of a connection, the library reports no session for a minute,
 * and a request sent then would go out with no pass and be refused as a visitor. That is
 * not a sign out. So before each request this asks the library for the session: with none
 * and no way to reach the sign-in service, the answer is "offline", and the app tries again.
 *
 * If the database refuses a pass the library thought was good (a device with a wrong
 * clock, say), the pass is renewed once and the app tries again. Only the sign-in service
 * saying the login cannot be renewed means the login has ended.
 */
export async function withPass<T>(client: SupabaseClient, run: () => Promise<T>): Promise<T> {
  const { data, error } = await client.auth.getSession();
  if (!data.session) {
    throw new BackendError(error !== null && isAuthRetryableFetchError(error) ? 'offline' : 'signed-out');
  }
  try {
    return await run();
  } catch (err) {
    if (!(err instanceof BackendError) || err.kind !== 'signed-out') throw err;
    const renewed = await client.auth.refreshSession();
    if (renewed.error && !isAuthRetryableFetchError(renewed.error)) {
      throw new BackendError('signed-out', renewed.error.message);
    }
    throw new BackendError('offline', 'The pass was refused and has been renewed. Try again.');
  }
}

class SupabaseBackend implements Backend {
  constructor(private readonly client: SupabaseClient) {}

  pull(sinceMs: number | null): Promise<Pulled> {
    return withPass(this.client, () => this.read(sinceMs));
  }

  push(changes: readonly Change[]): Promise<Refusal[]> {
    return withPass(this.client, () => this.send(changes));
  }

  /** The reading itself, with no check for a pass. The app uses pull. */
  async read(sinceMs: number | null): Promise<Pulled> {
    const since = sinceMs === null ? null : new Date(sinceMs).toISOString();
    const changes: Change[] = [];
    let newest: number | null = null;
    for (const table of TABLE_ORDER) {
      const spec = SPECS[table];
      for (let from = 0; ; from += PAGE) {
        let query = this.client.from(spec.name).select(spec.columns);
        if (since) query = query.gt('updated_at', since);
        const { data, error, status } = await query
          .order('updated_at', { ascending: true })
          .order(spec.key, { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) throw failure(error, status);
        const rows: unknown[] = data ?? [];
        for (const raw of rows) {
          const read = spec.read(raw);
          if (!read) continue;
          changes.push(read.change);
          newest = newest === null ? read.at : Math.max(newest, read.at);
        }
        if (rows.length < PAGE) break;
      }
    }
    return { changes, newest };
  }

  /** The saving itself, with no check for a pass. The app uses push. */
  async send(changes: readonly Change[]): Promise<Refusal[]> {
    const refusals: Refusal[] = [];
    for (const table of TABLE_ORDER) {
      const mine = changes.filter((c) => c.table === table);
      if (mine.length === 0) continue;
      const failed = await this.write(table, mine);
      if (!failed) continue;
      // Being unreachable, signed out or shut out is the same for every row: stop here.
      if (failed.kind !== 'fault') throw failed;
      if (mine.length === 1 && mine[0]) {
        refusals.push({ table, id: mine[0].id, reason: failed.message });
        continue;
      }
      // One row in the batch was refused. Send them one at a time to find which.
      for (const change of mine) {
        const alone = await this.write(table, [change]);
        if (!alone) continue;
        if (alone.kind !== 'fault') throw alone;
        refusals.push({ table, id: change.id, reason: alone.message });
      }
    }
    return refusals;
  }

  /** Saves a table's changes in one request for those kept and one for those removed. */
  private async write(table: Table, changes: readonly Change[]): Promise<BackendError | null> {
    const spec = SPECS[table];
    const kept: Record<string, unknown>[] = [];
    const removed: string[] = [];
    for (const change of changes) {
      switch (change.table) {
        case 'medicines':
          kept.push(medicineToRow(change.row));
          break;
        case 'appointments':
          if (change.row) kept.push(appointmentToRow(change.row));
          else removed.push(change.id);
          break;
        case 'checks':
          // A day with every answer cleared keeps its row, emptied, so other devices clear it too.
          kept.push(checkToRow(change.id, change.row));
          break;
        case 'events':
          if (change.row) kept.push(eventToRow(change.row));
          else removed.push(change.id);
          break;
      }
    }
    if (kept.length > 0) {
      const { error, status } = await this.client.from(spec.name).upsert(kept, { onConflict: spec.key });
      if (error) return failure(error, status);
    }
    if (removed.length > 0) {
      const { error, status } = await this.client
        .from(spec.name)
        .update({ removed_at: new Date().toISOString() })
        .in(spec.key, removed);
      if (error) return failure(error, status);
    }
    return null;
  }
}

export class SupabaseService implements Service {
  private readonly client: SupabaseClient;
  private readonly storage: Storage | null;
  private readonly requests: SupabaseBackend;
  readonly backend: Backend;

  constructor(url: string, key: string, storage: Storage | null = null) {
    this.client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    this.storage = storage;
    this.requests = new SupabaseBackend(this.client);
    this.backend = this.requests;
  }

  /**
   * Every request the app can make, sent with no check for a pass first. Only for
   * tests/live-api.test.ts, which sends them to the real database as a visitor to prove
   * that each names real tables and columns and is refused.
   */
  unguarded(): {
    pull: (sinceMs: number | null) => Promise<Pulled>;
    push: (changes: readonly Change[]) => Promise<Refusal[]>;
    library: () => Promise<Library>;
    membership: (userId: string) => Promise<Opened>;
  } {
    return {
      pull: (sinceMs) => this.requests.read(sinceMs),
      push: (changes) => this.requests.send(changes),
      library: () => this.readLibrary(),
      membership: (userId) => this.readMembership({ id: userId, email: '' }),
    };
  }

  /** The login this device last saw. Only an id and an email: never a password or a pass. */
  private remembered(): SessionUser | null {
    try {
      const raw = this.storage?.getItem(REMEMBERED_KEY);
      if (!raw) return null;
      const v: unknown = JSON.parse(raw);
      if (typeof v !== 'object' || v === null) return null;
      const { id, email } = v as { id?: unknown; email?: unknown };
      return typeof id === 'string' && typeof email === 'string' ? { id, email } : null;
    } catch {
      return null;
    }
  }

  private remember(user: SessionUser | null): void {
    try {
      if (user) this.storage?.setItem(REMEMBERED_KEY, JSON.stringify(user));
      else this.storage?.removeItem(REMEMBERED_KEY);
    } catch {
      // The device would not keep it. Without it the app asks for a sign in when offline.
    }
  }

  /** Asks the sign-in library who is signed in, for as long as it takes to say. */
  private async ask(): Promise<SessionAnswer> {
    const { data, error } = await this.client.auth.getSession();
    const answer: SessionAnswer = {
      user: toUser(data.session?.user),
      unreachable: error !== null && isAuthRetryableFetchError(error),
    };
    if (!answer.unreachable) this.remember(answer.user);
    return answer;
  }

  /**
   * Who is signed in, said at once where it can be. A device that has signed in before
   * answers from what it remembers, so the app can open what the device kept without
   * waiting on the internet. Whether that login still holds is settled by open(), which
   * the app asks straight afterwards.
   */
  async currentUser(): Promise<SessionUser | null> {
    const remembered = this.remembered();
    if (remembered) return remembered;
    const tooSlow = new Promise<null>((resolve) => {
      window.setTimeout(() => resolve(null), SESSION_WAIT_MS);
    });
    return whoIsSignedIn(await Promise.race([this.ask(), tooSlow]), null);
  }

  onUserChange(listener: (user: SessionUser | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((event, session) => {
      const user = toUser(session?.user);
      if (user) this.remember(user);
      else if (event === 'SIGNED_OUT') this.remember(null);
      // A missing session that is not a sign out means the pass could not be renewed
      // just now. The login is still on the device, so nothing is said about it.
      if (!user && event !== 'SIGNED_OUT') return;
      // Handed on after this callback returns: the listener goes on to read the record,
      // and the sign-in library must not be called again from inside its own callback.
      window.setTimeout(() => listener(user), 0);
    });
    return () => data.subscription.unsubscribe();
  }

  async signIn(email: string, password: string): Promise<SignInOutcome> {
    const { data, error } = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) {
      const user = toUser(data.user);
      if (user) this.remember(user);
      return user ? { ok: true, user } : { ok: false, reason: 'fault' };
    }
    if (isAuthRetryableFetchError(error) || error.status === 0 || error.status === undefined) {
      return { ok: false, reason: 'offline' };
    }
    if (error.code === 'invalid_credentials') return { ok: false, reason: 'wrong' };
    if (error.code === 'email_not_confirmed') return { ok: false, reason: 'unconfirmed' };
    if (error.code === 'over_request_rate_limit' || error.status === 429) return { ok: false, reason: 'too-many' };
    if (error.status >= 500) return { ok: false, reason: 'offline' };
    return { ok: false, reason: error.status === 400 ? 'wrong' : 'fault' };
  }

  async signOut(): Promise<void> {
    this.remember(null);
    await this.client.auth.signOut({ scope: 'local' });
  }

  async open(): Promise<Opened> {
    const answer = await this.ask();
    if (answer.unreachable) throw new BackendError('offline');
    const user = answer.user;
    if (!user) throw new BackendError('signed-out');
    return withPass(this.client, () => this.readMembership(user));
  }

  private async readMembership(user: SessionUser): Promise<Opened> {
    const member = await this.client.from('members').select('display_name, role').eq('user_id', user.id).maybeSingle();
    if (member.error) throw failure(member.error, member.status);
    const found: unknown = member.data;
    if (typeof found !== 'object' || found === null) return { member: null, household: null };
    const { display_name: displayName, role } = found as { display_name?: unknown; role?: unknown };

    const home = await this.client.from('household').select('app_name, time_zone, people, helper').maybeSingle();
    if (home.error) throw failure(home.error, home.status);
    return {
      member: {
        displayName: typeof displayName === 'string' ? displayName : null,
        role: role === 'owner' ? 'owner' : 'family',
      },
      household: readHousehold(home.data),
    };
  }

  library(): Promise<Library> {
    return withPass(this.client, () => this.readLibrary());
  }

  private async readLibrary(): Promise<Library> {
    const groups = await this.client.from('library_groups').select('title, sort_order').order('sort_order');
    if (groups.error) throw failure(groups.error, groups.status);
    const pages = await this.client
      .from('library_articles')
      .select('slug, title, group_title, sort_order, pinned, urgent, updated, summary, points, detail, sources')
      .order('sort_order');
    if (pages.error) throw failure(pages.error, pages.status);

    const titles: string[] = [];
    for (const raw of (groups.data ?? []) as unknown[]) {
      const title = typeof raw === 'object' && raw !== null ? (raw as { title?: unknown }).title : null;
      if (typeof title === 'string') titles.push(title);
    }
    const articles: Article[] = [];
    for (const raw of (pages.data ?? []) as unknown[]) {
      const article = readArticle(raw);
      if (article) articles.push(article);
    }
    return { groups: titles, articles };
  }
}
