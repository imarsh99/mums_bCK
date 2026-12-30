import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { forgetLibrary } from '../src/lib/library';
import { STORAGE_KEY, Store, type Seed } from '../src/lib/store';
import { zonedToUtc } from '../src/lib/time';
import type { Library } from '../src/lib/types';

const TZ = 'Australia/Perth';

const SEED: Seed = {
  appName: 'Test Diary',
  timeZone: TZ,
  people: [
    { id: 'a', label: 'Alex' },
    { id: 'b', label: 'Sam' },
  ],
  medicines: [
    { id: 'slow', name: 'Slow One', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, order: 1 },
    { id: 'quick', name: 'Quick One', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, order: 2 },
  ],
  appointments: [],
};

const LIBRARY: Library = {
  groups: ['Start Here', 'More'],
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
      detail: '### The Signs\n\nA sudden change needs help the same day.\n\n| Sign | What To Do |\n|---|---|\n| Numbness | Go to hospital |',
      sources: [{ label: 'A Health Site', url: 'https://example.org/signs' }],
    },
    {
      slug: 'walking-more',
      title: 'Walking A Little More',
      group: 'More',
      order: 1,
      pinned: false,
      urgent: false,
      updated: '2026-12-30',
      summary: 'Short walks, often.',
      points: [],
      detail: 'A hydrotherapy pool can help.',
      sources: [],
    },
  ],
};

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
}

// 10 am in Perth on Wednesday 30 December 2026.
const START = zonedToUtc('2026-12-30', 10, 0, TZ).getTime();
let clock = START;
const minutes = (n: number): void => {
  clock += n * 60_000;
};

function open(store: Store): void {
  render(<App store={store} preview={false} />);
}

async function goTo(hash: string): Promise<void> {
  window.location.hash = hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await Promise.resolve();
}

beforeEach(() => {
  clock = START;
  window.location.hash = '';
  forgetLibrary();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, status: 200, json: async () => LIBRARY })),
  );
  window.scrollTo = (() => {}) as typeof window.scrollTo;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the Today page', () => {
  it('logs a medicine with one press and says when it was last logged', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    expect(screen.getByRole('heading', { name: 'Wednesday 30 December' })).toBeTruthy();
    expect(screen.getAllByText('Not logged yet')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'I took Quick One now' }));

    expect(store.getState().events).toHaveLength(1);
    expect(store.getState().events[0]).toMatchObject({ type: 'dose', medId: 'quick', by: 'a' });
    expect(screen.getByRole('status').textContent).toContain('Quick One logged at 10:00 am.');
    expect(screen.getByText('Last logged at 10:00 am, just now')).toBeTruthy();
    expect(screen.getByRole('button', { name: /10:00 am, Quick One/ })).toBeTruthy();
  });

  it('never says when a next dose may be taken', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: 'I took Quick One now' }));
    minutes(90);
    fireEvent.click(screen.getByRole('button', { name: 'Pain 4 out of 10' }));
    const words = document.body.textContent ?? '';
    expect(words).toContain('Last logged at 10:00 am, 1 h 30 min ago');
    expect(words).not.toMatch(/next dose|can take|may take|due (in|at)|safe to take/i);
  });

  it('asks before logging the same medicine twice within a few minutes', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    const press = (): void => {
      fireEvent.click(screen.getByRole('button', { name: 'I took Quick One now' }));
    };
    press();
    minutes(5);
    press();
    const sheet = screen.getByRole('dialog', { name: 'Already Logged A Moment Ago' });
    expect(sheet.textContent).toContain('Quick One was logged at 10:00 am');
    fireEvent.click(within(sheet).getByRole('button', { name: 'The Same One. Do Not Log It Again' }));
    expect(store.getState().events).toHaveLength(1);

    press();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Another One. Log It' }));
    expect(store.getState().events).toHaveLength(2);

    // Half an hour later there is no question: it is plainly another one.
    minutes(30);
    press();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.getState().events).toHaveLength(3);
  });

  it('takes an entry away again with Undo', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: 'Pain 6 out of 10' }));
    expect(store.getState().events).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(store.getState().events).toHaveLength(0);
    expect(screen.getByText('Nothing logged yet today.')).toBeTruthy();
  });

  it('works out how long relief took and how long it lasted', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: 'I took Quick One now' }));
    minutes(40);
    fireEvent.click(screen.getByRole('button', { name: "It's Working" }));
    expect(screen.getByRole('status').textContent).toContain('Logged. That is 40 min after Quick One.');
    minutes(190);
    fireEvent.click(screen.getByRole('button', { name: "It's Wearing Off" }));
    expect(screen.getByRole('status').textContent).toContain('Logged. Relief lasted 3 h 10 min.');
    expect(screen.getByText('40 min after Quick One')).toBeTruthy();
    expect(screen.getByText('Relief lasted 3 h 10 min')).toBeTruthy();
  });

  it('logs a dose taken earlier at the time chosen, and refuses a time still to come', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: 'I took Slow One earlier' }));
    const sheet = screen.getByRole('dialog', { name: 'When Did You Take Slow One?' });

    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '11:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save This Time' }));
    expect(within(sheet).getByRole('alert').textContent).toContain('has not happened yet');
    expect(store.getState().events).toHaveLength(0);

    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '07:30' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save This Time' }));
    expect(store.getState().events).toHaveLength(1);
    expect(store.getState().events[0]?.at).toBe(zonedToUtc('2026-12-30', 7, 30, TZ).toISOString());
    expect(screen.getByText('Last logged at 7:30 am, 2 h 30 min ago')).toBeTruthy();
  });

  it('lets an entry have its time changed or be removed', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: 'Pain 7 out of 10' }));
    fireEvent.click(screen.getByRole('button', { name: /10:00 am, Pain 7 out of 10/ }));
    const sheet = screen.getByRole('dialog', { name: 'Pain 7 out of 10' });
    fireEvent.change(within(sheet).getByLabelText('Time'), { target: { value: '09:15' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save The New Time' }));
    expect(store.getState().events[0]?.at).toBe(zonedToUtc('2026-12-30', 9, 15, TZ).toISOString());

    fireEvent.click(screen.getByRole('button', { name: /9:15 am, Pain 7 out of 10/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove This Entry' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, Remove It' }));
    expect(store.getState().events).toHaveLength(0);
  });

  it('records who is logging, and lets the other person take over', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: 'Alex Is Logging' }));
    expect(screen.getByRole('button', { name: 'Sam Is Logging' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I took Slow One now' }));
    expect(store.getState().events[0]?.by).toBe('b');
    expect(screen.getByText('Logged by Sam')).toBeTruthy();
  });

  it('keeps the end of day answers, and clears one when it is pressed again', () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    fireEvent.click(screen.getByRole('button', { name: '10 Min' }));
    fireEvent.click(screen.getByRole('button', { name: 'Good' }));
    expect(store.getState().checks['2026-12-30']).toEqual({ walkMin: 10, sleep: 'good' });
    fireEvent.click(screen.getByRole('button', { name: '10 Min' }));
    expect(store.getState().checks['2026-12-30']).toEqual({ sleep: 'good' });
    fireEvent.click(screen.getByRole('button', { name: 'Good' }));
    expect(store.getState().checks['2026-12-30']).toBeUndefined();
  });
});

describe('History and the summary', () => {
  function seeded(): Store {
    const store = new Store(SEED, { now: () => clock });
    const at = (day: string, h: number, m: number): string => zonedToUtc(day, h, m, TZ).toISOString();
    store.addEvent({ type: 'dose', medId: 'slow', at: at('2026-12-29', 7, 30) });
    store.addEvent({ type: 'pain', score: 7, at: at('2026-12-29', 9, 55) });
    store.addEvent({ type: 'dose', medId: 'quick', at: at('2026-12-29', 10, 0) });
    store.addEvent({ type: 'relief', kind: 'working', at: at('2026-12-29', 10, 45) });
    store.addEvent({ type: 'pain', score: 3, at: at('2026-12-29', 11, 30) });
    store.addEvent({ type: 'relief', kind: 'wearing_off', at: at('2026-12-29', 13, 45) });
    store.setCheck('2026-12-29', { walkMin: 20, sleep: 'ok' });
    return store;
  }

  it('shows each day in plain sentences', async () => {
    open(seeded());
    await goTo('history');
    expect(await screen.findByRole('heading', { name: 'History' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Yesterday, Tuesday 29 December' })).toBeTruthy();
    expect(
      screen.getByText(
        'Slow One, once. Quick One, once. Pain from 3 to 7, average 5. Relief started about 45 min after a dose. Relief lasted about 3 h. Walked 20 min. Slept OK.',
      ),
    ).toBeTruthy();
  });

  it('opens one day with its entries', async () => {
    open(seeded());
    await goTo('day-2026-12-29');
    expect(await screen.findByRole('heading', { name: 'Yesterday, Tuesday 29 December' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /10:00 am, Quick One/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /1:45 pm, It is wearing off/ })).toBeTruthy();
  });

  it('writes the summary for the specialist', async () => {
    open(seeded());
    await goTo('summary');
    expect(await screen.findByRole('heading', { name: 'Summary For The Specialist' })).toBeTruthy();
    expect(screen.getByText('17 December 2026 to 30 December 2026. Entries on 1 day of 14.')).toBeTruthy();
    expect(screen.getByText('Quick One: logged once, about 1 a day on the days with entries.')).toBeTruthy();
    expect(screen.getByText('After Quick One, relief usually started in about 45 min (marked once).')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '7 Days' }));
    expect(screen.getByText('24 December 2026 to 30 December 2026. Entries on 1 day of 7.')).toBeTruthy();
  });
});

describe('the Library', () => {
  it('lists the pages with Start Here first, and finds one by a word in its detail', async () => {
    open(new Store(SEED, { now: () => clock }));
    await goTo('library');
    expect(await screen.findByRole('heading', { name: 'Start Here' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /When To Get Help Straight Away/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Walking A Little More/ })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Search The Library'), { target: { value: 'hydrotherapy' } });
    expect(screen.getByRole('heading', { name: '1 Page Found' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /When To Get Help/ })).toBeNull();

    fireEvent.change(screen.getByLabelText('Search The Library'), { target: { value: 'zebra' } });
    expect(screen.getByRole('heading', { name: 'Nothing Found' })).toBeTruthy();
  });

  it('opens a page on the short version and keeps the detail behind one button', async () => {
    open(new Store(SEED, { now: () => clock }));
    await goTo('read-warning-signs');
    expect(await screen.findByRole('heading', { name: 'When To Get Help Straight Away' })).toBeTruthy();
    expect(screen.getByText('In an emergency call 000.')).toBeTruthy();
    expect(screen.getByText('Know the signs.')).toBeTruthy();
    expect(screen.queryByText('A sudden change needs help the same day.')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Read The Full Detail' }));
    expect(screen.getByText('A sudden change needs help the same day.')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'What To Do' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'A Health Site' }).getAttribute('href')).toBe('https://example.org/signs');
  });

  it('says so when a page is not there', async () => {
    open(new Store(SEED, { now: () => clock }));
    await goTo('read-no-such-page');
    expect(await screen.findByRole('heading', { name: 'Page Not Found' })).toBeTruthy();
  });
});

describe('the About page', () => {
  it('adds a medicine, which then shows on the Today page', async () => {
    const store = new Store(SEED, { now: () => clock });
    open(store);
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Add A Medicine' }));
    const sheet = screen.getByRole('dialog', { name: 'Add A Medicine' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save This Medicine' }));
    expect(within(sheet).getByRole('alert').textContent).toContain('Give the medicine a name.');

    fireEvent.change(within(sheet).getByLabelText('Name'), { target: { value: 'Third One' } });
    fireEvent.change(within(sheet).getByLabelText('Dose, As The Label Says'), { target: { value: 'One tablet at night' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'When Needed' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save This Medicine' }));

    const added = store.getState().medicines.find((m) => m.name === 'Third One');
    expect(added).toMatchObject({ role: 'breakthrough', dose: 'One tablet at night', archived: false, order: 3 });

    await goTo('today');
    expect(await screen.findByRole('button', { name: 'I took Third One now' })).toBeTruthy();
  });

  it('hides a medicine that is no longer taken, without losing its old entries', async () => {
    const store = new Store(SEED, { now: () => clock });
    store.addEvent({ type: 'dose', medId: 'quick' });
    open(store);
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Change Quick One' }));
    const sheet = screen.getByRole('dialog', { name: 'Change Quick One' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'No, Not Taken Any More' }));
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save This Medicine' }));

    await goTo('today');
    await screen.findByRole('heading', { name: 'Wednesday 30 December' });
    expect(screen.queryByRole('button', { name: 'I took Quick One now' })).toBeNull();
    expect(screen.getByRole('button', { name: /10:00 am, Quick One/ })).toBeTruthy();
  });

  it('makes the text larger', async () => {
    open(new Store(SEED, { now: () => clock }));
    await goTo('about');
    fireEvent.click(await screen.findByRole('button', { name: 'Larger' }));
    expect(document.documentElement.dataset.text).toBe('larger');
  });
});

describe('saving on the device', () => {
  it('finds its entries again the next time it opens', () => {
    const storage = new MemoryStorage();
    const first = new Store(SEED, { storage, now: () => clock });
    first.addEvent({ type: 'pain', score: 5 });
    expect(storage.getItem(STORAGE_KEY)).toContain('"score":5');

    const second = new Store(SEED, { storage, now: () => clock });
    expect(second.getState().events).toHaveLength(1);
  });

  it('starts a preview on invented entries, marked as samples, and clears them in one go', () => {
    const storage = new MemoryStorage();
    const store = new Store(SEED, { storage, autoSample: true, now: () => clock });
    const events = store.getState().events;
    expect(events.length).toBeGreaterThan(50);
    expect(events.every((e) => e.sample === true)).toBe(true);
    expect(events.every((e) => Date.parse(e.at) <= clock)).toBe(true);
    expect(store.hasSample()).toBe(true);

    store.addEvent({ type: 'pain', score: 2 });
    store.clearSample();
    expect(store.getState().events).toHaveLength(1);
    expect(Object.keys(store.getState().checks)).toHaveLength(0);
    expect(store.hasSample()).toBe(false);

    // Once anything is saved, opening again does not bring the samples back.
    const again = new Store(SEED, { storage, autoSample: true, now: () => clock });
    expect(again.hasSample()).toBe(false);
  });

  it('carries on without saving when the device refuses', () => {
    const refusing = new MemoryStorage();
    refusing.setItem = () => {
      throw new Error('full');
    };
    const store = new Store(SEED, { storage: refusing, now: () => clock });
    expect(() => store.addEvent({ type: 'pain', score: 1 })).not.toThrow();
    expect(store.getState().events).toHaveLength(1);
  });

  it('ignores saved data it does not recognise', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, '{"version":99}');
    const store = new Store(SEED, { storage, now: () => clock });
    expect(store.getState().medicines).toHaveLength(2);
    expect(store.getState().events).toHaveLength(0);
  });
});
