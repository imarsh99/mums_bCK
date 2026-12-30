// The hosted app end to end through the real client library and the app's real service
// layer. Only the far end is stood in for: web requests are answered by tests/support/
// supabase-stub.ts the way a Supabase project answers them. This is the closest a test
// can get to a real sign-in without a real password.

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hosted, KEYS } from '../src/hosted/Hosted';
import { SupabaseService } from '../src/hosted/supabase';
import { forgetLibrary, setLibrarySource } from '../src/lib/library';
import { StubSupabase } from './support/supabase-stub';

// Invented, and only ever sent to the stand-in above.
const RIGHT = 'three-invented-words';
const MUM = { id: '11111111-1111-4111-8111-111111111111', email: 'mum@example.org', password: RIGHT, member: true };
const DAD = { id: '22222222-2222-4222-8222-222222222222', email: 'dad@example.org', password: RIGHT, member: true };
const STRANGER = { id: '33333333-3333-4333-8333-333333333333', email: 'stranger@example.org', password: RIGHT, member: false };

let stub: StubSupabase;

function open(): SupabaseService {
  const service = new SupabaseService(stub.url, stub.key, window.localStorage);
  render(<Hosted service={service} storage={window.localStorage} />);
  return service;
}

async function goTo(hash: string): Promise<void> {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await Promise.resolve();
}

async function signIn(email: string, password: string): Promise<void> {
  await screen.findByRole('heading', { name: 'Sign In' });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
}

const tookQuick = (): Promise<HTMLElement> => screen.findByRole('button', { name: 'I took Quick One now' }, { timeout: 4000 });
const dataReads = (): number => stub.seen.filter((s) => s.method === 'GET' && s.path.startsWith('/rest/v1/')).length;

beforeEach(() => {
  window.localStorage.clear();
  window.location.hash = '';
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  delete document.documentElement.dataset.text;
  stub = new StubSupabase();
  stub.logins = [MUM, DAD, STRANGER];
  stub.household = {
    app_name: 'Test Diary',
    time_zone: 'Australia/Perth',
    people: [
      { id: 'a', label: 'Alex' },
      { id: 'b', label: 'Sam' },
    ],
    helper: 'Jo',
  };
  stub.libraryGroups = [{ title: 'Start Here', sort_order: 1 }];
  stub.libraryArticles = [
    {
      slug: 'warning-signs',
      title: 'When To Get Help Straight Away',
      group_title: 'Start Here',
      sort_order: 1,
      pinned: true,
      urgent: true,
      updated: '2026-12-30',
      summary: 'In an emergency call 000.',
      points: ['Know the signs.'],
      detail: 'The detail.',
      sources: [],
    },
  ];
  stub.seed('medicines', { id: 'slow', name: 'Slow One', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, sort_order: 1 });
  stub.seed('medicines', { id: 'quick', name: 'Quick One', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, sort_order: 2 });
  stub.seed('appointments', { id: 'ap', title: 'A Specialist', when_text: 'February', note: '' });
  vi.stubGlobal('fetch', stub.fetch);
});

afterEach(() => {
  cleanup();
  forgetLibrary();
  setLibrarySource(null);
  vi.unstubAllGlobals();
});

describe('signing in through the real client library', () => {
  it('asks the sign-in service nothing, and the record nothing, until someone signs in', async () => {
    open();
    await screen.findByRole('heading', { name: 'Sign In' });
    expect(stub.seen).toEqual([]);
  });

  it('turns the service\'s refusal of a wrong password into plain words, and reads nothing', async () => {
    open();
    await signIn(MUM.email, 'not-those-words');
    expect((await screen.findByRole('alert')).textContent).toBe('That email or password is not right. Check both and try again.');
    expect(dataReads()).toBe(0);
    expect(screen.getByRole('button', { name: 'Sign In' })).toHaveProperty('disabled', false);
  });

  it('says the sign-in service cannot be reached when there is no connection', async () => {
    stub.online = false;
    open();
    await signIn(MUM.email, RIGHT);
    expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toContain('cannot be reached');
  });

  it('opens the record after the right email and password, with what the database holds', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    expect(await tookQuick()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I took Slow One now' })).toBeTruthy();
    expect(screen.getByText('Test Diary')).toBeTruthy();

    // Every read of the record carried her own pass, never just the public key.
    const reads = stub.seen.filter((s) => s.path.startsWith('/rest/v1/'));
    expect(reads.length).toBeGreaterThan(0);
    expect(reads.every((s) => s.signedIn && s.status === 200)).toBe(true);

    await goTo('about');
    expect(await screen.findByText('A Specialist')).toBeTruthy();
    expect(document.body.textContent).toContain(`Signed in as ${MUM.email}.`);
  });

  it('stays signed in when the app is closed and opened again', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    cleanup();

    open();
    expect(await tookQuick()).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
    expect(stub.seen.filter((s) => s.path.includes('grant_type=password'))).toHaveLength(1);
  });

  it('tells a login that is not part of the family so, and shows it nothing', async () => {
    open();
    await signIn(STRANGER.email, RIGHT);
    await screen.findByRole('heading', { name: 'This Login Is Not Linked Yet' }, { timeout: 4000 });
    expect(document.body.textContent).not.toContain('Quick One');
    expect(window.localStorage.getItem(KEYS.record(STRANGER.id))).toBeNull();
  });
});

describe('the record, read and written through the real client library', () => {
  it('saves each kind of entry as the right row, and a removal as a mark, not a deletion', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    fireEvent.click(await tookQuick());
    fireEvent.click(screen.getByRole('button', { name: 'Pain 7 out of 10' }));
    fireEvent.click(screen.getByRole('button', { name: "It's Working" }));
    fireEvent.change(screen.getByLabelText(/note/i), { target: { value: 'A bad night.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Note' }));

    await waitFor(() => expect(stub.kept('events')).toHaveLength(4), { timeout: 4000 });
    const byType = (type: string): Record<string, unknown> | undefined => stub.rows('events').find((r) => r.type === type);
    expect(byType('dose')).toMatchObject({ medicine_id: 'quick', score: null, relief: null, note: null, logged_by: 'a', removed_at: null, created_by: MUM.id });
    expect(byType('pain')).toMatchObject({ score: 7, medicine_id: null, relief: null, note: null });
    expect(byType('relief')).toMatchObject({ relief: 'working', medicine_id: null, score: null, note: null });
    expect(byType('note')).toMatchObject({ note: 'A bad night.', medicine_id: null, score: null, relief: null });
    expect(String(byType('dose')?.at)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    // Remove the note.
    fireEvent.click(screen.getByRole('button', { name: /A bad night\./ }));
    const sheet = await screen.findByRole('dialog');
    fireEvent.click(within(sheet).getByRole('button', { name: 'Remove This Entry' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Yes, Remove It' }));
    await waitFor(() => expect(stub.kept('events')).toHaveLength(3), { timeout: 4000 });
    expect(stub.rows('events')).toHaveLength(4);
    expect(byType('note')?.removed_at).toBeTruthy();

    // Undo brings the same row back.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(stub.kept('events')).toHaveLength(4), { timeout: 4000 });
    expect(stub.rows('events')).toHaveLength(4);
  });

  it('shows on a second login what the first one logged, read back from the database\'s own rows', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(stub.kept('events')).toHaveLength(1), { timeout: 4000 });
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign Out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign In' });
    cleanup();
    window.location.hash = '';

    open();
    await signIn(DAD.email, RIGHT);
    await tookQuick();
    expect(await screen.findByRole('button', { name: /, Quick One\. Change or remove this entry/ })).toBeTruthy();
    expect(screen.getByText(/Last logged at .*, just now/)).toBeTruthy();
  });

  it('saves the end of day check and a changed medicine', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    fireEvent.click(screen.getByRole('button', { name: '10 Min' }));
    await waitFor(() => expect(stub.rows('daily_checks')).toHaveLength(1), { timeout: 4000 });
    expect(stub.rows('daily_checks')[0]).toMatchObject({ walk_min: 10, sleep: null, bowels: null, dizzy: null, fall: null });
    expect(String(stub.rows('daily_checks')[0]?.day)).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Change Slow One' }));
    fireEvent.change(screen.getByLabelText('Dose, As The Label Says'), { target: { value: 'One tablet twice a day' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save This Medicine' }));
    await waitFor(() => expect(stub.rows('medicines').find((m) => m.id === 'slow')?.dose).toBe('One tablet twice a day'), { timeout: 4000 });
    expect(stub.rows('medicines').find((m) => m.id === 'slow')).toMatchObject({ name: 'Slow One', sort_order: 1, archived: false });
  });

  it('keeps an entry on the device when the connection drops, and sends it when it is back', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    stub.online = false;
    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    expect(await screen.findByText('Not Sent Yet', {}, { timeout: 5000 })).toBeTruthy();
    expect(stub.rows('events')).toHaveLength(0);

    stub.online = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again Now' }));
    await waitFor(() => expect(stub.kept('events')).toHaveLength(1), { timeout: 5000 });
    await waitFor(() => expect(screen.queryByText('Not Sent Yet')).toBeNull(), { timeout: 5000 });
  });

  it('reads the library from the database', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    await goTo('library');
    expect(await screen.findByText('When To Get Help Straight Away')).toBeTruthy();
  });

  it('signs out for real: the pass is handed back and nothing of the record stays on the device', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(stub.kept('events')).toHaveLength(1), { timeout: 4000 });
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign Out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign In' });

    const left = Object.keys(window.localStorage);
    expect(left.filter((k) => k.startsWith('mums-back:'))).toEqual([KEYS.device]);
    expect(left.filter((k) => k.includes('auth-token'))).toEqual([]);
    expect(JSON.stringify(window.localStorage)).not.toContain('Quick One');
    expect(stub.seen.some((s) => s.path.startsWith('/auth/v1/logout'))).toBe(true);
  });
});

describe('a login\'s hourly pass, through the real client library', () => {
  const sessionKey = (): string => Object.keys(window.localStorage).find((k) => k.endsWith('-auth-token')) ?? '';
  const expirePass = (): void => {
    const key = sessionKey();
    const session = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
    session.expires_at = Math.floor(Date.now() / 1000) - 600;
    window.localStorage.setItem(key, JSON.stringify(session));
  };
  const setOnline = (online: boolean): void => {
    Object.defineProperty(window.navigator, 'onLine', { value: online, configurable: true });
    if (online) window.dispatchEvent(new Event('online'));
  };

  afterEach(() => {
    setOnline(true);
  });

  it('renews a pass the database will not take, and keeps the person signed in', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    stub.refuseCurrentPasses();

    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    await waitFor(() => expect(stub.kept('events')).toHaveLength(1), { timeout: 12_000 });
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
    expect(stub.seen.some((s) => s.path.includes('grant_type=refresh_token') && s.status === 200)).toBe(true);
  }, 20_000);

  it('goes back to the sign in page when the login has really ended, and sends what was waiting once they sign in again', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    // Time passes, so the medicines are old news by the time the login ends.
    stub.later(90);
    stub.endLogin(MUM.id);

    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    await screen.findByRole('heading', { name: 'Sign In' }, { timeout: 12_000 });
    expect(stub.rows('events')).toHaveLength(0);
    // The record's copy is gone from the device. The entry that was not sent is kept.
    expect(window.localStorage.getItem(KEYS.record(MUM.id))).toBeNull();
    expect(window.localStorage.getItem(KEYS.sync(MUM.id))).toContain('pain');

    stub.restoreLogin(MUM.id);
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    await waitFor(() => expect(stub.kept('events')).toHaveLength(1), { timeout: 8000 });
    expect(stub.kept('events')[0]).toMatchObject({ type: 'pain', score: 4 });
    expect(await screen.findByRole('button', { name: /, Pain 4 out of 10/ })).toBeTruthy();
    // The whole record was read again, not only what changed lately.
    expect(screen.getByRole('button', { name: 'I took Slow One now' })).toBeTruthy();
    await goTo('about');
    expect(await screen.findByText('A Specialist')).toBeTruthy();
  }, 30_000);

  it('opens at once from what the device kept when there is no connection and the pass has run out, and is not signed out', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(stub.kept('events')).toHaveLength(1), { timeout: 4000 });
    cleanup();

    expirePass();
    stub.online = false;
    setOnline(false);
    const started = Date.now();
    open();
    expect(await tookQuick()).toBeTruthy();
    expect(Date.now() - started).toBeLessThan(3000);
    expect(await screen.findByRole('button', { name: /, Quick One\. Change or remove this entry/ })).toBeTruthy();

    // Logging still works, and the app says the entry has not been sent.
    fireEvent.click(screen.getByRole('button', { name: 'Pain 6 out of 10' }));
    expect(await screen.findByText('Not Sent Yet', {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
    expect(stub.kept('events')).toHaveLength(1);
  }, 20_000);

  it('is not signed out when the connection comes back before the pass could be renewed', async () => {
    open();
    await signIn(MUM.email, RIGHT);
    await tookQuick();
    cleanup();

    // The pass has run out and the first try at renewing it fails for want of a connection.
    expirePass();
    stub.online = false;
    open();
    await tookQuick();
    fireEvent.click(screen.getByRole('button', { name: 'Pain 5 out of 10' }));

    // Then the connection is back. Until the library tries again, it reports no session.
    // Nothing may be sent without a pass in that gap, and nobody may be signed out by it.
    stub.online = true;
    const before = stub.seen.length;
    fireEvent.click(screen.getByRole('button', { name: 'Pain 2 out of 10' }));
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
    const since = stub.seen.slice(before).filter((s) => s.path.startsWith('/rest/v1/'));
    expect(since.filter((s) => !s.signedIn)).toEqual([]);
    expect(screen.getByRole('button', { name: 'I took Quick One now' })).toBeTruthy();
  }, 60_000);
});

