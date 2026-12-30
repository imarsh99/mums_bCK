// Puts the research library into the database without the pages passing through
// anyone's hands, and proves afterwards that every page arrived as it was written.
//
// The pages live outside the repo, in private/library. Nothing in the app can write to
// the library tables, and this machine holds no key that can. So a load is three steps:
//
//   1. node scripts/load-library.mjs plan
//      Builds the library file from the pages and prints a short SQL statement. That
//      statement makes a function which accepts one text and nothing else: the text
//      whose SHA-256 is written inside it. The database's owner runs the statement.
//
//   2. node scripts/load-library.mjs send
//      Sends the library file to that function. Anyone could call the function, and it
//      would refuse them, because only this exact file has that fingerprint.
//
//   3. The owner runs the two statements that "plan" printed last: one shuts the
//      function to everyone again, and one reads a fingerprint of what is now in the
//      tables. node scripts/load-library.mjs check <fingerprint> compares it with the pages.
//
// The function stays in the database between loads, shut. Each load replaces it with one
// that knows the new file's fingerprint.
//
// A page that is not in the file is left alone. To take a page out, delete its row.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLibrary } from './build-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const US = '\x1f';
const RS = '\x1e';
const GS = '\x1d';

const md5 = (text) => createHash('md5').update(text, 'utf8').digest('hex');
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

function library(dir) {
  const lib = buildLibrary(dir);
  return { lib, body: JSON.stringify(lib) };
}

/** One fingerprint for the whole library, worked out the same way in SQL below. */
export function fingerprint(lib) {
  const pages = [...lib.articles]
    .sort((a, b) => (a.slug < b.slug ? -1 : 1))
    .map((a) => {
      const whole = [
        a.slug,
        a.title,
        a.group,
        String(a.order),
        String(a.pinned),
        String(a.urgent),
        a.updated,
        a.summary,
        a.points.join(RS),
        a.detail,
        a.sources.map((s) => `${s.label}${GS}${s.url}`).join(RS),
      ].join(US);
      return `${a.slug}:${md5(whole)}`;
    });
  const groups = lib.groups.map((g, i) => `${g}:${i + 1}`);
  return md5(`${groups.join(',')}|${pages.join(',')}`);
}

const FINGERPRINT_SQL = `select md5(
  (select string_agg(title || ':' || sort_order, ',' order by sort_order) from public.library_groups)
  || '|' ||
  (select string_agg(slug || ':' || md5(concat_ws(E'\\x1f', slug, title, group_title, sort_order::text,
      pinned::text, urgent::text, updated::text, summary,
      (select coalesce(string_agg(p, E'\\x1e' order by o), '') from jsonb_array_elements_text(points) with ordinality x(p, o)),
      detail,
      (select coalesce(string_agg((s ->> 'label') || E'\\x1d' || (s ->> 'url'), E'\\x1e' order by o), '')
         from jsonb_array_elements(sources) with ordinality y(s, o)))), ',' order by slug)
   from public.library_articles)
) as fingerprint,
(select count(*) from public.library_groups) as groups,
(select count(*) from public.library_articles) as pages;`;

function loaderSql(hash) {
  return `create or replace function public.load_library(body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $load$
declare
  doc jsonb;
begin
  if encode(sha256(convert_to(body, 'UTF8')), 'hex') <> '${hash}' then
    raise exception 'This is not the library file that was expected.';
  end if;
  doc := body::jsonb;
  insert into public.library_groups (title, sort_order)
    select g.title, g.position::int
    from jsonb_array_elements_text(doc -> 'groups') with ordinality as g(title, position)
    on conflict (title) do update set sort_order = excluded.sort_order;
  insert into public.library_articles
      (slug, title, group_title, sort_order, pinned, urgent, updated, summary, points, detail, sources)
    select a ->> 'slug', a ->> 'title', a ->> 'group', (a ->> 'order')::int, (a ->> 'pinned')::boolean,
           (a ->> 'urgent')::boolean, (a ->> 'updated')::date, a ->> 'summary', a -> 'points', a ->> 'detail', a -> 'sources'
    from jsonb_array_elements(doc -> 'articles') as a
    on conflict (slug) do update set
      title = excluded.title, group_title = excluded.group_title, sort_order = excluded.sort_order,
      pinned = excluded.pinned, urgent = excluded.urgent, updated = excluded.updated, summary = excluded.summary,
      points = excluded.points, detail = excluded.detail, sources = excluded.sources;
  return jsonb_build_object(
    'groups', (select count(*) from public.library_groups),
    'pages', (select count(*) from public.library_articles));
end;
$load$;
revoke all on function public.load_library(text) from public, authenticated;
grant execute on function public.load_library(text) to anon;`;
}

function env() {
  const out = { url: process.env.VITE_SUPABASE_URL, key: process.env.VITE_SUPABASE_KEY };
  const file = join(root, '.env.production');
  if ((!out.url || !out.key) && existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*(VITE_SUPABASE_URL|VITE_SUPABASE_KEY)\s*=\s*(.+?)\s*$/.exec(line);
      if (m && m[1] === 'VITE_SUPABASE_URL') out.url ??= m[2];
      if (m && m[1] === 'VITE_SUPABASE_KEY') out.key ??= m[2];
    }
  }
  if (!out.url || !out.key) throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_KEY are not set, here or in .env.production');
  return out;
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  const dir = join(root, 'private', 'library');
  if (!existsSync(dir)) throw new Error('private/library is not on this machine, so there is nothing to load');
  const { lib, body } = library(dir);

  if (command === 'plan') {
    console.log(`-- ${lib.articles.length} pages in ${lib.groups.length} groups, ${Buffer.byteLength(body)} bytes.`);
    console.log(`-- Fingerprint the tables should have afterwards: ${fingerprint(lib)}`);
    console.log('\n-- 1. Run this as the owner, then run "send":\n');
    console.log(loaderSql(sha256(body)));
    console.log('\n-- 2. After "send", run this as the owner:\n');
    console.log('revoke execute on function public.load_library(text) from anon, authenticated, public;');
    console.log('\n-- 3. And this, then give its fingerprint to "check":\n');
    console.log(FINGERPRINT_SQL);
    return;
  }

  if (command === 'send') {
    const { url, key } = env();
    const res = await fetch(`${url}/rest/v1/rpc/load_library`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify({ body }),
    });
    const text = await res.text();
    console.log(`${res.status} ${text}`);
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (command === 'check') {
    const expected = fingerprint(lib);
    if (!arg) throw new Error('give the fingerprint the database returned');
    console.log(arg === expected ? `Match. The tables hold these ${lib.articles.length} pages exactly.` : `NO MATCH. Pages give ${expected}, the tables gave ${arg}.`);
    if (arg !== expected) process.exitCode = 1;
    return;
  }

  console.log('Use: node scripts/load-library.mjs plan | send | check <fingerprint>');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`load-library: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
