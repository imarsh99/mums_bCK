// A stand-in for a Supabase project at the level of web requests, so the real client
// library and the app's real service layer can be run end to end in a test: signing in,
// the pass that sign-in hands back, and every read and write of the record.
//
// It answers the way the real services answer, in the respects the app relies on:
//   - sign-in returns a session for the right email and password, and the documented
//     "invalid_credentials" error for anything else
//   - a request with no session is refused outright (401)
//   - a login that is not a member reads empty tables and may not write (403)
//   - the server stamps updated_at itself, in its own way of writing a time
//   - a dose must point to a medicine, and a pain score must be 0 to 10
//
// The first three were confirmed against the real project (docs/security.md).

type Row = Record<string, unknown>;

export interface StubLogin {
  id: string;
  email: string;
  password: string;
  member: boolean;
}

export interface Seen {
  method: string;
  path: string;
  status: number;
  /** True when the request carried a signed-in login's pass, not just the public key. */
  signedIn: boolean;
}

const DATA_TABLES = ['medicines', 'appointments', 'daily_checks', 'events'] as const;
type DataTable = (typeof DATA_TABLES)[number];

function b64url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

export class StubSupabase {
  readonly url = 'https://stub-project.supabase.test';
  readonly key = 'sb_publishable_stub';
  online = true;
  logins: StubLogin[] = [];
  household: Row | null = null;
  libraryGroups: Row[] = [];
  libraryArticles: Row[] = [];
  readonly seen: Seen[] = [];
  private clock = Date.parse('2026-12-30T00:00:00Z');
  private readonly tables: Record<DataTable, Map<string, Row>> = {
    medicines: new Map(),
    appointments: new Map(),
    daily_checks: new Map(),
    events: new Map(),
  };
  private readonly passes = new Map<string, string>();
  private readonly ended = new Set<string>();
  private issued = 0;

  /** The time the server writes on a row: its own clock, in its own format. */
  private stamp(): string {
    this.clock += 1000;
    return new Date(this.clock).toISOString().replace('Z', '+00:00');
  }

  /** Puts a row in as the database's owner would. */
  seed(table: DataTable, row: Row): void {
    const key = String(table === 'daily_checks' ? row.day : row.id);
    this.tables[table].set(key, { removed_at: null, ...row, updated_at: this.stamp() });
  }

  /** Lets time pass on the server's clock, so that rows already there are old. */
  later(minutes: number): void {
    this.clock += minutes * 60_000;
  }

  rows(table: DataTable): Row[] {
    return [...this.tables[table].values()];
  }

  kept(table: DataTable): Row[] {
    return this.rows(table).filter((r) => r.removed_at === null || r.removed_at === undefined);
  }

  /** Refuses every pass now held, though each login can still get a new one. A device with a wrong clock sees this. */
  refuseCurrentPasses(): void {
    this.passes.clear();
  }

  /** Ends a login for good, as deleting it or revoking its sessions in the dashboard would. */
  endLogin(id: string): void {
    this.ended.add(id);
    for (const [pass, userId] of this.passes) if (userId === id) this.passes.delete(pass);
  }

  /** Lets an ended login sign in afresh. */
  restoreLogin(id: string): void {
    this.ended.delete(id);
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const address = new URL(request.url);
    const method = request.method.toUpperCase();
    const body = method === 'GET' || method === 'HEAD' ? '' : await request.text();
    const pass = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const userId = this.passes.get(pass) ?? null;

    let res: Response;
    if (!this.online) {
      this.seen.push({ method, path: address.pathname + address.search, status: 0, signedIn: userId !== null });
      throw new TypeError('Failed to fetch');
    } else if (address.pathname.startsWith('/auth/v1/')) {
      res = this.auth(method, address, body, userId, pass);
    } else if (address.pathname.startsWith('/rest/v1/')) {
      res = this.rest(method, address, body, userId);
    } else {
      res = json(404, { message: `the stub has no ${address.pathname}` });
    }
    this.seen.push({ method, path: address.pathname + address.search, status: res.status, signedIn: userId !== null });
    return res;
  };

  private session(login: StubLogin): Row {
    this.issued += 1;
    const now = Math.floor(Date.now() / 1000);
    const pass = [
      b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
      b64url(JSON.stringify({ sub: login.id, email: login.email, role: 'authenticated', aud: 'authenticated', exp: now + 3600, n: this.issued })),
      b64url('not-a-real-signature'),
    ].join('.');
    this.passes.set(pass, login.id);
    return {
      access_token: pass,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: now + 3600,
      refresh_token: `refresh-${login.id}-${this.issued}`,
      user: {
        id: login.id,
        aud: 'authenticated',
        role: 'authenticated',
        email: login.email,
        email_confirmed_at: '2026-12-30T00:00:00Z',
        app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {},
        identities: [],
        created_at: '2026-12-30T00:00:00Z',
        updated_at: '2026-12-30T00:00:00Z',
      },
    };
  }

  private auth(method: string, address: URL, body: string, userId: string | null, pass: string): Response {
    const version = { 'x-supabase-api-version': '2024-01-01' };
    if (address.pathname === '/auth/v1/token' && method === 'POST') {
      const sent = JSON.parse(body) as { email?: string; password?: string; refresh_token?: string };
      if (address.searchParams.get('grant_type') === 'password') {
        const login = this.logins.find((l) => l.email.toLowerCase() === (sent.email ?? '').toLowerCase());
        if (!login || login.password !== sent.password) {
          return json(400, { code: 'invalid_credentials', message: 'Invalid login credentials' }, version);
        }
        return json(200, this.session(login));
      }
      if (address.searchParams.get('grant_type') === 'refresh_token') {
        const id = /^refresh-(.+)-\d+$/.exec(sent.refresh_token ?? '')?.[1];
        const login = this.logins.find((l) => l.id === id);
        if (!login || this.ended.has(login.id)) {
          return json(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' }, version);
        }
        return json(200, this.session(login));
      }
    }
    if (address.pathname === '/auth/v1/logout' && method === 'POST') {
      this.passes.delete(pass);
      return new Response(null, { status: 204 });
    }
    if (address.pathname === '/auth/v1/user' && method === 'GET') {
      const login = this.logins.find((l) => l.id === userId);
      if (!login) return json(401, { code: 'bad_jwt', message: 'invalid JWT' }, version);
      return json(200, this.session(login).user);
    }
    return json(404, { message: `the stub has no ${method} ${address.pathname}` });
  }

  private rest(method: string, address: URL, body: string, userId: string | null): Response {
    const table = address.pathname.replace('/rest/v1/', '');
    if (userId === null) {
      return json(401, { code: '42501', details: null, hint: null, message: `permission denied for table ${table}` });
    }
    const member = this.logins.some((l) => l.id === userId && l.member);

    if (method === 'GET') {
      if (!member) return json(200, []);
      if (table === 'members') {
        const wanted = address.searchParams.get('user_id')?.replace(/^eq\./, '');
        return json(
          200,
          this.logins.filter((l) => l.member && (!wanted || l.id === wanted)).map(() => ({ display_name: null, role: 'family' })),
        );
      }
      if (table === 'household') return json(200, this.household ? [this.household] : []);
      if (table === 'library_groups') return json(200, this.libraryGroups);
      if (table === 'library_articles') return json(200, this.libraryArticles);
      if ((DATA_TABLES as readonly string[]).includes(table)) {
        const key = table === 'daily_checks' ? 'day' : 'id';
        const since = address.searchParams.get('updated_at')?.replace(/^gt\./, '');
        const sinceMs = since ? Date.parse(since) : null;
        const offset = Number(address.searchParams.get('offset') ?? '0');
        const limit = Number(address.searchParams.get('limit') ?? '1000');
        const found = this.rows(table as DataTable)
          .filter((r) => sinceMs === null || Date.parse(String(r.updated_at)) > sinceMs)
          .sort(
            (a, b) =>
              Date.parse(String(a.updated_at)) - Date.parse(String(b.updated_at)) || String(a[key]).localeCompare(String(b[key])),
          );
        return json(200, found.slice(offset, offset + limit));
      }
      return json(404, { code: 'PGRST205', message: `Could not find the table 'public.${table}' in the schema cache` });
    }

    if (!(DATA_TABLES as readonly string[]).includes(table)) {
      return json(403, { code: '42501', message: `permission denied for table ${table}` });
    }
    if (!member) {
      return json(403, { code: '42501', message: `new row violates row-level security policy for table "${table}"` });
    }
    const data = this.tables[table as DataTable];
    const key = table === 'daily_checks' ? 'day' : 'id';

    if (method === 'POST') {
      if (address.searchParams.get('on_conflict') !== key) {
        return json(400, { code: 'PGRST204', message: 'the stub expected an upsert on the key column' });
      }
      const sent = JSON.parse(body) as Row[];
      for (const row of sent) {
        if (table === 'events' && row.type === 'dose' && !this.tables.medicines.has(String(row.medicine_id))) {
          return json(409, { code: '23503', message: 'insert or update on table "events" violates foreign key constraint' });
        }
        if (table === 'events' && row.type === 'pain' && (typeof row.score !== 'number' || row.score < 0 || row.score > 10)) {
          return json(400, { code: '23514', message: 'new row for relation "events" violates check constraint' });
        }
      }
      for (const row of sent) {
        const id = String(row[key]);
        const before = data.get(id);
        data.set(id, { ...before, ...row, created_by: before?.created_by ?? userId, updated_by: userId, updated_at: this.stamp() });
      }
      return new Response(null, { status: 201 });
    }

    if (method === 'PATCH') {
      const filter = address.searchParams.get(key) ?? '';
      const ids = /^in\.\((.*)\)$/.exec(filter)?.[1]?.split(',').map((s) => s.replace(/^"|"$/g, '')) ?? [];
      const patch = JSON.parse(body) as Row;
      for (const id of ids) {
        const before = data.get(id);
        if (before) data.set(id, { ...before, ...patch, updated_by: userId, updated_at: this.stamp() });
      }
      return new Response(null, { status: 204 });
    }

    return json(405, { message: `the stub has no ${method} for ${table}` });
  }
}
