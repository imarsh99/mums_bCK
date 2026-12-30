// The hosted app end to end, against the stand-in record: signing in, a login that is
// not part of the family, saving to the shared record, working without a connection,
// and signing out.

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FakeRecord, FakeService } from '../src/hosted/fake';
import { Hosted, KEYS } from '../src/hosted/Hosted';
import type { SessionUser } from '../src/hosted/service';
import { forgetLibrary, setLibrarySource } from '../src/lib/library';
import type { Medicine } from '../src/lib/types';

const MUM: SessionUser = { id: 'mum-id', email: 'mum@example.org' };
const DAD: SessionUser = { id: 'dad-id', email: 'dad@example.org' };
const STRANGER: SessionUser = { id: 'stranger-id', email: 'stranger@example.org' };
// Invented, and only ever checked against the stand-in record in this file.
const RIGHT = 'the-right-words';

const SLOW: Medicine = { id: 'slow', name: 'Slow One', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, order: 1 };
const QUICK: Medicine = { id: 'quick', name: 'Quick One', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, order: 2 };

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
}

let record: FakeRecord;

function newRecord(): FakeRecord {
  const rec = new FakeRecord({
    household: {
      appName: 'Test Diary',
      timeZone: 'Australia/Perth',
      people: [
        { id: 'a', label: 'Alex' },
        { id: 'b', label: 'Sam' },
      ],
      helper: 'Jo',
    },
    logins: [
      { id: MUM.id, email: MUM.email, password: RIGHT, member: true },
      { id: DAD.id, email: DAD.email, password: RIGHT, member: true },
      { id: STRANGER.id, email: STRANGER.email, password: RIGHT, member: false },
    ],
    library: {
      groups: ['Start Here'],
      articles: [
        {
          slug: 'warning-signs',
          title: 'When To Get Help Straight Away',
          group: 'Start Here',
          order: 1,
          pinned: true,
          urgent: true,
          updated: '2026-12-30',
          summary: 'In an emergency call 000.',
          points: ['Know the signs.'],
          detail: 'The detail.',
          sources: [],
        },
      ],
    },
  });
  rec.put({ table: 'medicines', id: SLOW.id, row: SLOW });
  rec.put({ table: 'medicines', id: QUICK.id, row: QUICK });
  return rec;
}

async function goTo(hash: string): Promise<void> {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await Promise.resolve();
}

function type(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function signIn(email: string, password: string): Promise<void> {
  await screen.findByRole('heading', { name: 'Sign In' });
  type('Email', email);
  type('Password', password);
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
}

const tookQuick = (): Promise<HTMLElement> => screen.findByRole('button', { name: 'I took Quick One now' });

beforeEach(() => {
  record = newRecord();
  window.location.hash = '';
  window.scrollTo = (() => {}) as typeof window.scrollTo;
  delete document.documentElement.dataset.text;
});

afterEach(() => {
  cleanup();
  forgetLibrary();
  setLibrarySource(null);
});

describe('signing in', () => {
  it('shows nothing of the record until someone signs in', async () => {
    render(<Hosted service={new FakeService(record)} storage={new MemoryStorage()} />);
    await screen.findByRole('heading', { name: 'Sign In' });
    const words = document.body.textContent ?? '';
    expect(words).not.toContain('Quick One');
    expect(words).not.toContain('Test Diary');
    expect(record.pulls).toBe(0);
  });

  it('says so plainly when the email or password is wrong, and opens nothing', async () => {
    render(<Hosted service={new FakeService(record)} storage={new MemoryStorage()} />);
    await signIn(MUM.email, 'not-the-right-words');
    expect((await screen.findByRole('alert')).textContent).toBe('That email or password is not right. Check both and try again.');
    expect(screen.queryByRole('button', { name: 'I took Quick One now' })).toBeNull();
    expect(record.pulls).toBe(0);
  });

  it('asks for both before trying', async () => {
    render(<Hosted service={new FakeService(record)} storage={new MemoryStorage()} />);
    await screen.findByRole('heading', { name: 'Sign In' });
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Type your email and your password, then press Sign In.');
  });

  it('says when the sign-in service cannot be reached', async () => {
    record.online = false;
    render(<Hosted service={new FakeService(record)} storage={new MemoryStorage()} />);
    await signIn(MUM.email, RIGHT);
    expect((await screen.findByRole('alert')).textContent).toContain('cannot be reached');
  });

  it('can show the password while it is typed', async () => {
    render(<Hosted service={new FakeService(record)} storage={new MemoryStorage()} />);
    await screen.findByRole('heading', { name: 'Sign In' });
    const field = screen.getByLabelText('Password') as HTMLInputElement;
    expect(field.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Show The Password' }));
    expect(field.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide The Password' }));
    expect(field.type).toBe('password');
  });

  it('opens the family\'s record after a correct sign in', async () => {
    render(<Hosted service={new FakeService(record)} storage={new MemoryStorage()} />);
    await signIn(` ${MUM.email.toUpperCase()} `, RIGHT);
    expect(await tookQuick()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I took Slow One now' })).toBeTruthy();
    expect(screen.getByText('Test Diary')).toBeTruthy();
    expect(document.title).toBe('Test Diary');
  });

  it('remembers the login on the device', async () => {
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    expect(await tookQuick()).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Sign In' })).toBeNull();
  });
});

describe('a login that is not part of the family', () => {
  it('is told so, sees nothing of the record, and can sign out', async () => {
    const storage = new MemoryStorage();
    render(<Hosted service={new FakeService(record)} storage={storage} />);
    await signIn(STRANGER.email, RIGHT);
    await screen.findByRole('heading', { name: 'This Login Is Not Linked Yet' });
    const words = document.body.textContent ?? '';
    expect(words).toContain(STRANGER.email);
    expect(words).not.toContain('Quick One');
    expect(storage.keys().filter((k) => k.includes('record') || k.includes('home'))).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign In' });
  });

  it('gets in with Try Again once it has been added', async () => {
    render(<Hosted service={new FakeService(record, STRANGER)} storage={new MemoryStorage()} />);
    await screen.findByRole('heading', { name: 'This Login Is Not Linked Yet' });
    const login = record.logins.find((l) => l.id === STRANGER.id);
    if (login) login.member = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await tookQuick()).toBeTruthy();
  });

  it('is shut out at once if it is removed from the family while the app is open', async () => {
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(record.kept('events')).toHaveLength(1));

    const login = record.logins.find((l) => l.id === MUM.id);
    if (login) login.member = false;
    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    await screen.findByRole('heading', { name: 'This Login Is Not Linked Yet' }, { timeout: 3000 });
    expect(record.kept('events')).toHaveLength(1);
  });
});

describe('the shared record', () => {
  it('saves an entry to the family\'s record, and a second device shows it', async () => {
    const first = render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(record.kept('events')).toHaveLength(1));
    expect(record.kept('events')[0]?.row).toMatchObject({ type: 'dose', medId: 'quick', by: 'a' });
    first.unmount();

    render(<Hosted service={new FakeService(record, DAD)} storage={new MemoryStorage()} />);
    await tookQuick();
    expect(await screen.findByRole('button', { name: /, Quick One\. Change or remove this entry/ })).toBeTruthy();
  });

  it('keeps working without a connection, says what has not been sent, and sends it when the connection is back', async () => {
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    await tookQuick();
    expect(screen.queryByText('Not Sent Yet')).toBeNull();

    record.online = false;
    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    expect(await screen.findByText('Not Sent Yet', {}, { timeout: 3000 })).toBeTruthy();
    expect(document.body.textContent).toContain("1 change made here is kept on this device and will be sent to the family's record");
    expect(record.kept('events')).toHaveLength(0);

    record.online = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again Now' }));
    await waitFor(() => expect(record.kept('events')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Not Sent Yet')).toBeNull());
  });

  it('opens from what the device kept when the record cannot be reached', async () => {
    const storage = new MemoryStorage();
    const first = render(<Hosted service={new FakeService(record, MUM)} storage={storage} />);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(record.kept('events')).toHaveLength(1));
    first.unmount();

    record.online = false;
    render(<Hosted service={new FakeService(record, MUM)} storage={storage} />);
    await tookQuick();
    expect(await screen.findByRole('button', { name: /, Quick One\. Change or remove this entry/ })).toBeTruthy();
  });

  it('will not show an empty diary the first time if the record cannot be read', async () => {
    record.online = false;
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    await screen.findByRole('heading', { name: 'The Record Did Not Open' });
    expect(screen.queryByRole('button', { name: 'I took Quick One now' })).toBeNull();

    record.online = true;
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await tookQuick()).toBeTruthy();
  });

  it('says so, and names who to tell, when the record refuses a change', async () => {
    record.refuse = (c) => (c.table === 'events' && c.row?.type === 'pain' ? 'no' : null);
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    await tookQuick();
    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    expect(await screen.findByText('Not Saved', {}, { timeout: 3000 })).toBeTruthy();
    expect(document.body.textContent).toContain("1 change made here could not be saved to the family's record. It is still on this device. Tell Jo.");
  });

  it('reads the library from the record', async () => {
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    await tookQuick();
    await goTo('library');
    expect(await screen.findByText('When To Get Help Straight Away')).toBeTruthy();
  });
});

describe('the About page when hosted', () => {
  it('shows who is signed in and that everything is saved, and offers nothing that only suits one device', async () => {
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    await tookQuick();
    await goTo('about');
    await screen.findByRole('heading', { name: 'This Login' });
    const words = document.body.textContent ?? '';
    expect(words).toContain(`Signed in as ${MUM.email}.`);
    expect(words).toContain("Everything here is saved to the family's record.");
    expect(screen.queryByRole('button', { name: 'Erase Everything On This Device' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Load Sample Entries' })).toBeNull();
    expect(words).not.toContain('This is a preview');
  });

  it('signs out after asking, and leaves nothing of the record on the device', async () => {
    const storage = new MemoryStorage();
    render(<Hosted service={new FakeService(record, MUM)} storage={storage} />);
    fireEvent.click(await tookQuick());
    await waitFor(() => expect(record.kept('events')).toHaveLength(1));
    expect(storage.getItem(KEYS.record(MUM.id))).toContain('Quick One');

    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign Out' }));
    expect(document.body.textContent).toContain('Sign out on this device? You will need the email and password to open it again.');
    fireEvent.click(screen.getByRole('button', { name: 'Stay Signed In' }));
    expect(screen.getByRole('heading', { name: 'This Login' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign In' });
    expect(storage.keys()).toEqual([KEYS.device]);
    expect(record.kept('events')).toHaveLength(1);
  });

  it('warns before signing out with changes that have not been sent', async () => {
    render(<Hosted service={new FakeService(record, MUM)} storage={new MemoryStorage()} />);
    await tookQuick();
    record.online = false;
    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    await screen.findByText('Not Sent Yet', {}, { timeout: 3000 });
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign Out' }));
    expect(document.body.textContent).toContain("Sign out now? 1 change made here has not reached the family's record and would be lost.");
  });

  it('keeps the text size someone chose for the sign in page too', async () => {
    const storage = new MemoryStorage();
    const first = render(<Hosted service={new FakeService(record, MUM)} storage={storage} />);
    await tookQuick();
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Larger' }));
    await waitFor(() => expect(storage.getItem(KEYS.device)).toContain('larger'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign Out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Sign Out' }));
    await screen.findByRole('heading', { name: 'Sign In' });
    first.unmount();
    delete document.documentElement.dataset.text;

    render(<Hosted service={new FakeService(record)} storage={storage} />);
    await screen.findByRole('heading', { name: 'Sign In' });
    expect(document.documentElement.dataset.text).toBe('larger');
  });
});
