// @vitest-environment node
//
// A check against the real database, run by hand and skipped otherwise:
//
//   VITE_LIVE=1 VITE_SUPABASE_URL=... VITE_SUPABASE_KEY=... npx vitest run tests/live-api.test.ts
//
// It sends every request the app can make, exactly as the app makes it, but as a visitor
// who is not signed in. The database understands a request before it decides whether to
// allow it, so each answer tells two things at once:
//   401 with code 42501   the request names real tables and columns, and a visitor is refused
//   anything else         the app is asking for something the database does not have
// Nothing is read and nothing is written: every request is refused.

import { describe, expect, it } from 'vitest';
import { SupabaseService } from '../src/hosted/supabase';
import type { Change } from '../src/lib/changes';

const live = import.meta.env.VITE_LIVE === '1';
const url: unknown = import.meta.env.VITE_SUPABASE_URL;
const key: unknown = import.meta.env.VITE_SUPABASE_KEY;

interface Seen {
  method: string;
  path: string;
  status: number;
  code: string;
}

describe.skipIf(!live)('the app\'s requests, sent to the real database as a visitor', () => {
  it('are all understood, and all refused', async () => {
    if (typeof url !== 'string' || typeof key !== 'string') throw new Error('set VITE_SUPABASE_URL and VITE_SUPABASE_KEY');
    // The sign-in library keeps a timer on window. There is no window here.
    (globalThis as { window?: unknown }).window = globalThis;

    const seen: Seen[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await real(input, init);
      const text = await res.clone().text();
      let code = '';
      try {
        code = String((JSON.parse(text) as { code?: unknown }).code ?? '');
      } catch {
        code = '';
      }
      const address = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      seen.push({ method: init?.method ?? 'GET', path: address.pathname + address.search, status: res.status, code });
      // Hand the app an empty success, so it carries on and makes its next request too.
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    try {
      const app = new SupabaseService(url, key).unguarded();
      await app.pull(null);
      await app.pull(Date.parse('2026-12-30T00:00:00Z'));
      const changes: Change[] = [
        { table: 'medicines', id: 'probe-med', row: { id: 'probe-med', name: 'Probe', role: 'regular', shape: 'round', tone: 'euc', dose: '', archived: false, order: 9 } },
        { table: 'appointments', id: 'probe-appt', row: { id: 'probe-appt', title: 'Probe', when: '', note: '' } },
        { table: 'appointments', id: 'probe-gone', row: null },
        { table: 'checks', id: '2026-12-30', row: { walkMin: 5, sleep: 'ok', bowels: true, dizzy: false, fall: false } },
        { table: 'checks', id: '2026-12-29', row: null },
        { table: 'events', id: 'probe-dose', row: { id: 'probe-dose', type: 'dose', medId: 'probe-med', at: '2026-12-30T00:00:00.000Z', by: 'a' } },
        { table: 'events', id: 'probe-pain', row: { id: 'probe-pain', type: 'pain', score: 3, at: '2026-12-30T00:00:00.000Z', by: 'a' } },
        { table: 'events', id: 'probe-relief', row: { id: 'probe-relief', type: 'relief', kind: 'working', at: '2026-12-30T00:00:00.000Z', by: 'a' } },
        { table: 'events', id: 'probe-note', row: { id: 'probe-note', type: 'note', text: 'Probe.', at: '2026-12-30T00:00:00.000Z', by: 'a' } },
        { table: 'events', id: 'probe-removed', row: null },
      ];
      await app.push(changes);
      await app.library();
      // The stand-in answer to "is this login a member" is a list, which the app reads as
      // not a member, so the question about the household is asked here by hand.
      await app.membership('00000000-0000-4000-8000-000000000000');
    } finally {
      globalThis.fetch = real;
    }
    {
      const path = '/rest/v1/household?select=app_name%2Ctime_zone%2Cpeople%2Chelper';
      const res = await real(`${url}${path}`, { headers: { apikey: key } });
      const body = (await res.json()) as { code?: unknown };
      seen.push({ method: 'GET', path, status: res.status, code: String(body.code ?? '') });
    }

    const tables = new Set(seen.map((s) => s.path.split('?')[0]?.replace('/rest/v1/', '')));
    expect([...tables].sort()).toEqual(
      ['appointments', 'daily_checks', 'events', 'household', 'library_articles', 'library_groups', 'medicines', 'members'].sort(),
    );
    const methods = new Set(seen.map((s) => s.method));
    expect([...methods].sort()).toEqual(['GET', 'PATCH', 'POST']);
    const odd = seen.filter((s) => s.status !== 401 || s.code !== '42501');
    expect(odd, JSON.stringify(odd, null, 2)).toEqual([]);
    console.log(`${seen.length} requests, every one understood and refused:\n` + seen.map((s) => `  ${s.status} ${s.method} ${s.path.slice(0, 110)}`).join('\n'));
  }, 60_000);
});
