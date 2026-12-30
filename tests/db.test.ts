// @vitest-environment node
//
// The database's rules, run against a real Postgres held in memory. The migration files
// are applied as they are, on top of a small stand-in for what Supabase provides (the
// API's roles, the auth schema and the grants a new table gets by default).

import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const files = import.meta.glob<string>('../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
const MIGRATIONS = Object.keys(files)
  .sort()
  .map((name) => files[name] ?? '');

const STAND_IN = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  -- The role the sign-in service makes logins as. It is given nothing of ours.
  create role supabase_auth_admin nologin noinherit;
  create schema auth;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique,
    email_confirmed_at timestamptz
  );
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role, supabase_auth_admin;
  grant all on auth.users to supabase_auth_admin;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

const TABLES = [
  'members',
  'household',
  'medicines',
  'events',
  'daily_checks',
  'appointments',
  'library_groups',
  'library_articles',
];

let db: PGlite;

async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await db.query<T>(sql, params);
  return result.rows;
}

async function addLogin(email: string, confirmed: boolean): Promise<string> {
  const made = await rows<{ id: string }>(
    'insert into auth.users (email, email_confirmed_at) values ($1, $2) returning id',
    [email, confirmed ? new Date().toISOString() : null],
  );
  const first = made[0];
  if (!first) throw new Error('the login was not made');
  return first.id;
}

/** Runs something the way the API would for a visitor (uid null) or a signed-in login. */
async function as<T>(uid: string | null, run: () => Promise<T>): Promise<T> {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return await run();
  } finally {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
  }
}

async function refusal(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error('expected the database to refuse, and it did not');
}

async function isMember(uid: string): Promise<boolean> {
  const found = await rows('select 1 from public.members where user_id = $1', [uid]);
  return found.length === 1;
}

let mum = '';
let dad = '';
let stranger = '';

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STAND_IN);
  expect(MIGRATIONS.length).toBeGreaterThan(0);
  for (const sql of MIGRATIONS) await db.exec(sql);
  // What the owner loads once the tables exist.
  await db.exec(`
    insert into public.household (app_name, time_zone, people)
      values ('Test Diary', 'Australia/Perth', '[{"id":"a","label":"Alex"}]');
    insert into public.library_groups (title, sort_order) values ('Start Here', 1);
    insert into public.library_articles (slug, title, group_title, updated, summary)
      values ('warning-signs', 'When To Get Help', 'Start Here', '2026-12-30', 'Call for help.');
    insert into public.medicines (id, name, role, shape, tone) values ('slow', 'Slow One', 'regular', 'oblong', 'euc');
    insert into public.events (id, type, at, logged_by, medicine_id)
      values ('seed-dose', 'dose', '2026-12-30T02:00:00Z', 'a', 'slow');
  `);
  stranger = await addLogin('stranger@example.org', false);
  mum = await addLogin('mum@example.org', true);
  dad = await addLogin('dad@example.org', true);
}, 60_000);

describe('the database', () => {
  it('has row level security on for every table the API serves', async () => {
    const found = await rows<{ relname: string; relrowsecurity: boolean }>(
      `select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' order by c.relname`,
    );
    expect(found.map((t) => t.relname)).toEqual([...TABLES].sort());
    expect(found.every((t) => t.relrowsecurity)).toBe(true);
  });

  it('gives someone who is not signed in nothing at all', async () => {
    for (const table of TABLES) {
      const message = await refusal(() => as(null, () => rows(`select * from public.${table}`)));
      expect(message).toMatch(/permission denied/);
    }
    const write = await refusal(() =>
      as(null, () => rows("insert into public.events (id, type, at, logged_by, score) values ('x', 'pain', now(), 'a', 5)")),
    );
    expect(write).toMatch(/permission denied/);
  });

  it('shows a login that is not a member nothing, and lets it write nothing', async () => {
    expect(await isMember(stranger)).toBe(false);
    for (const table of TABLES) {
      const seen = await as(stranger, () => rows(`select * from public.${table}`));
      expect(seen).toEqual([]);
    }
    const insert = await refusal(() =>
      as(stranger, () =>
        rows("insert into public.events (id, type, at, logged_by, score) values ('x', 'pain', now(), 'a', 5)"),
      ),
    );
    expect(insert).toMatch(/row-level security/);
    await as(stranger, () => rows("update public.medicines set name = 'Changed' where id = 'slow'"));
    const med = await rows<{ name: string }>("select name from public.medicines where id = 'slow'");
    expect(med[0]?.name).toBe('Slow One');
  });

  it('makes a confirmed login a member, who can read and write the record', async () => {
    expect(await isMember(mum)).toBe(true);
    expect(await isMember(dad)).toBe(true);

    await as(mum, async () => {
      expect(await rows('select * from public.household')).toHaveLength(1);
      expect(await rows('select * from public.library_articles')).toHaveLength(1);
      expect(await rows('select * from public.members')).toHaveLength(2);

      await rows(
        "insert into public.medicines (id, name, role, shape, tone, sort_order) values ('quick', 'Quick One', 'breakthrough', 'round', 'plum', 2)",
      );
      await rows("insert into public.events (id, type, at, logged_by, medicine_id) values ('e-dose', 'dose', now(), 'a', 'quick')");
      await rows("insert into public.events (id, type, at, logged_by, score) values ('e-pain', 'pain', now(), 'a', 7)");
      await rows("insert into public.events (id, type, at, logged_by, relief) values ('e-relief', 'relief', now(), 'a', 'working')");
      await rows("insert into public.events (id, type, at, logged_by, note) values ('e-note', 'note', now(), 'a', 'A bad night.')");
      await rows("insert into public.daily_checks (day, walk_min, sleep, fall) values ('2026-12-30', 10, 'ok', false)");
      await rows("insert into public.appointments (id, title, when_text) values ('ap-1', 'A Specialist', 'February')");
      expect(await rows('select * from public.events')).toHaveLength(5);
    });

    // The way the app saves: insert, or change the row that is already there.
    await as(dad, async () => {
      await rows(
        `insert into public.events (id, type, at, logged_by, score, removed_at) values ('e-pain', 'pain', now(), 'a', 4, null)
         on conflict (id) do update set score = excluded.score, at = excluded.at, removed_at = excluded.removed_at`,
      );
      await rows("update public.events set removed_at = now() where id = 'e-note'");
    });
    const pain = await rows<{ score: number }>("select score from public.events where id = 'e-pain'");
    expect(pain[0]?.score).toBe(4);
  });

  it('does not let a member delete, or write to members, the household or the library', async () => {
    const attempts = [
      "delete from public.events where id = 'e-dose'",
      "delete from public.medicines where id = 'quick'",
      "insert into public.members (user_id) values (gen_random_uuid())",
      "update public.members set role = 'owner'",
      "delete from public.members",
      "update public.household set app_name = 'Mine'",
      "insert into public.library_groups (title) values ('Extra')",
      "update public.library_articles set summary = 'Changed'",
      "delete from public.library_articles",
    ];
    for (const sql of attempts) {
      const message = await refusal(() => as(mum, () => rows(sql)));
      expect(message, sql).toMatch(/permission denied/);
    }
  });

  it('cannot be made to run its private helpers from outside', async () => {
    const message = await refusal(() => as(mum, () => rows('select * from app_private.enrolment')));
    expect(message).toMatch(/permission denied/);
    const asVisitor = await refusal(() => as(null, () => rows('select app_private.is_member()')));
    expect(asVisitor).toMatch(/permission denied/);
  });

  it('keeps the door the library is loaded through shut', async () => {
    for (const uid of [null, mum]) {
      const message = await refusal(() => as(uid, () => rows("select public.load_library('{}')")));
      expect(message).toMatch(/permission denied/);
    }
    const asOwner = await refusal(() => rows("select public.load_library('{}')"));
    expect(asOwner).toMatch(/not being loaded/);
  });

  it('enrols a login made by the sign-in service, which holds no rights over our tables', async () => {
    await db.exec('set role supabase_auth_admin');
    let id = '';
    try {
      const made = await rows<{ id: string }>(
        "insert into auth.users (email, email_confirmed_at) values ('made-by-the-service@example.org', now()) returning id",
      );
      id = made[0]?.id ?? '';
    } finally {
      await db.exec('reset role');
    }
    expect(await isMember(id)).toBe(true);
    await rows('delete from auth.users where id = $1', [id]);
  });

  it('stamps each row with its own time and the login that changed it', async () => {
    const other = '00000000-0000-4000-8000-000000000001';
    await as(mum, () =>
      rows(
        `insert into public.events (id, type, at, logged_by, score, updated_at, updated_by, created_by)
         values ('e-stamp', 'pain', now(), 'a', 3, '2000-01-01', $1, $1)`,
        [other],
      ),
    );
    const made = await rows<{ updated_at: Date; updated_by: string; created_by: string }>(
      "select updated_at, updated_by, created_by from public.events where id = 'e-stamp'",
    );
    expect(new Date(made[0]?.updated_at ?? 0).getFullYear()).toBeGreaterThan(2020);
    expect(made[0]?.updated_by).toBe(mum);
    expect(made[0]?.created_by).toBe(mum);

    await as(dad, () => rows("update public.events set score = 2, created_by = $1 where id = 'e-stamp'", [other]));
    const changed = await rows<{ updated_by: string; created_by: string }>(
      "select updated_by, created_by from public.events where id = 'e-stamp'",
    );
    expect(changed[0]?.updated_by).toBe(dad);
    expect(changed[0]?.created_by).toBe(mum);
  });

  it('holds an entry to one kind, and a dose to a medicine on the list', async () => {
    const bad = [
      "insert into public.events (id, type, at, logged_by) values ('b1', 'dose', now(), 'a')",
      "insert into public.events (id, type, at, logged_by, score) values ('b2', 'pain', now(), 'a', 11)",
      "insert into public.events (id, type, at, logged_by, relief, note) values ('b3', 'relief', now(), 'a', 'working', 'and a note')",
      "insert into public.events (id, type, at, logged_by, medicine_id) values ('b4', 'dose', now(), 'a', 'not-a-medicine')",
      "insert into public.events (id, type, at, logged_by, score) values ('b5', 'sneeze', now(), 'a', 1)",
    ];
    for (const sql of bad) {
      const message = await refusal(() => as(mum, () => rows(sql)));
      expect(message, sql).toMatch(/violates (check|foreign key) constraint/);
    }
  });

  it('enrols a login when its email is confirmed later, not before', async () => {
    const late = await addLogin('late@example.org', false);
    expect(await isMember(late)).toBe(false);
    await rows('update auth.users set email_confirmed_at = now() where id = $1', [late]);
    expect(await isMember(late)).toBe(true);
  });

  it('stops enrolling at the limit, and when enrolment is closed', async () => {
    const count = await rows<{ n: number }>('select count(*)::int as n from public.members');
    const now = count[0]?.n ?? 0;
    await rows('update app_private.enrolment set max_members = $1', [now + 1]);

    const fits = await addLogin('fits@example.org', true);
    const over = await addLogin('over@example.org', true);
    expect(await isMember(fits)).toBe(true);
    expect(await isMember(over)).toBe(false);

    await rows('update app_private.enrolment set max_members = 20, open = false');
    const closed = await addLogin('closed@example.org', true);
    expect(await isMember(closed)).toBe(false);
    expect(await as(closed, () => rows('select * from public.events'))).toEqual([]);
  });

  it('takes the record away at once from a login that leaves the family', async () => {
    const leaver = await addLogin('leaver@example.org', false);
    await rows('insert into public.members (user_id) values ($1)', [leaver]);
    expect((await as(leaver, () => rows('select * from public.events'))).length).toBeGreaterThan(0);

    await rows('delete from public.members where user_id = $1', [leaver]);
    expect(await as(leaver, () => rows('select * from public.events'))).toEqual([]);

    await rows('insert into public.members (user_id) values ($1)', [leaver]);
    await rows('delete from auth.users where id = $1', [leaver]);
    expect(await isMember(leaver)).toBe(false);
  });
});
