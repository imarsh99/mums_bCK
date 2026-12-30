// The hosted app from the outside in: who is signed in on this device, whether that
// login belongs to the family's record, and the record itself once it is open.
//
// What this device keeps between visits, each under a key that carries the login's id:
//   record   the store's copy of the record, so the app opens at once and works offline
//   sync     changes made here that the record has not taken yet
//   home     the record's settings (its name, time zone and people)
//   library  the last copy of the library that was read
// and, for whoever uses the device, its own settings (text size, who is logging).
// Signing out removes the first four.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { App } from '../App';
import type { HostedInfo } from '../app-context';
import { forgetLibrary, setLibrarySource } from '../lib/library';
import { Store, type Seed } from '../lib/store';
import { BackendError, Sync } from '../lib/sync';
import type { Library, Settings } from '../lib/types';
import { CannotOpen, NotLinked, SignIn, Waiting, type CannotOpenWhy } from './screens';
import type { Household, Service, SessionUser } from './service';

export const KEYS = {
  record: (userId: string): string => `mums-back:record:${userId}`,
  sync: (userId: string): string => `mums-back:sync:${userId}`,
  home: (userId: string): string => `mums-back:home:${userId}`,
  library: (userId: string): string => `mums-back:library:${userId}`,
  device: 'mums-back:device',
};

/** The library is asked for again after this long, so new research shows without a restart. */
const LIBRARY_FRESH_MS = 10 * 60_000;

type Stage =
  | { name: 'starting' }
  | { name: 'signed-out' }
  | { name: 'opening'; user: SessionUser }
  | { name: 'not-linked'; user: SessionUser }
  | { name: 'cannot-open'; user: SessionUser; why: CannotOpenWhy }
  | { name: 'ready'; user: SessionUser; store: Store; sync: Sync; household: Household };

function readJson(storage: Storage | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

function writeJson(storage: Storage | null, key: string, value: unknown): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    // The device would not keep it. The app still works; it only opens more slowly next time.
  }
}

function remove(storage: Storage | null, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Nothing to remove.
  }
}

function keptHousehold(storage: Storage | null, userId: string): Household | null {
  const v = readJson(storage, KEYS.home(userId));
  if (typeof v !== 'object' || v === null) return null;
  const h = v as Partial<Household>;
  return typeof h.appName === 'string' && typeof h.timeZone === 'string' && Array.isArray(h.people)
    ? { appName: h.appName, timeZone: h.timeZone, people: h.people, helper: typeof h.helper === 'string' ? h.helper : null }
    : null;
}

function keptLibrary(storage: Storage | null, userId: string): Library | null {
  const v = readJson(storage, KEYS.library(userId));
  if (typeof v !== 'object' || v === null) return null;
  const l = v as Partial<Library>;
  return Array.isArray(l.groups) && Array.isArray(l.articles) ? { groups: l.groups, articles: l.articles } : null;
}

/** The settings that belong to the device and not to a login. */
export function deviceSettings(storage: Storage | null): Partial<Settings> {
  const v = readJson(storage, KEYS.device);
  if (typeof v !== 'object' || v === null) return {};
  const s = v as Partial<Settings>;
  const out: Partial<Settings> = {};
  if (s.textSize === 'standard' || s.textSize === 'larger') out.textSize = s.textSize;
  if (typeof s.person === 'string') out.person = s.person;
  return out;
}

export function Hosted({ service, storage }: { service: Service; storage: Storage | null }): ReactNode {
  const [stage, setStage] = useState<Stage>({ name: 'starting' });
  // undefined until the first answer about who is signed in.
  const who = useRef<string | null | undefined>(undefined);
  const turn = useRef(0);
  const running = useRef<Sync | null>(null);

  const close = useCallback((): void => {
    running.current?.stop();
    running.current = null;
  }, []);

  /** Removes what this device kept of the record for a login. What is waiting to be sent can be kept. */
  const forgetRecord = useCallback(
    (userId: string, andWaiting: boolean): void => {
      remove(storage, KEYS.record(userId));
      remove(storage, KEYS.home(userId));
      remove(storage, KEYS.library(userId));
      if (andWaiting) remove(storage, KEYS.sync(userId));
      forgetLibrary();
    },
    [storage],
  );

  /** A login that is not, or is no longer, part of the family: nothing of the record stays on the device. */
  const shutOut = useCallback(
    (user: SessionUser): void => {
      turn.current += 1;
      close();
      forgetRecord(user.id, true);
      setStage({ name: 'not-linked', user });
    },
    [close, forgetRecord],
  );

  const openFor = useCallback(
    async (user: SessionUser): Promise<void> => {
      turn.current += 1;
      const mine = turn.current;
      const stale = (): boolean => turn.current !== mine;
      close();

      const make = (household: Household): { store: Store; sync: Sync } => {
        const seed: Seed = {
          appName: household.appName,
          timeZone: household.timeZone,
          people: household.people,
          medicines: [],
          appointments: [],
        };
        const link: { sync: Sync | null } = { sync: null };
        const store = new Store(seed, {
          storage,
          storageKey: KEYS.record(user.id),
          settings: deviceSettings(storage),
          onChange: (change) => link.sync?.note(change),
        });
        const sync = new Sync(store, service.backend, { storage, storageKey: KEYS.sync(user.id) });
        link.sync = sync;
        return { store, sync };
      };

      const show = (household: Household, store: Store, sync: Sync): void => {
        setLibrarySource(
          async () => {
            try {
              const library = await service.library();
              writeJson(storage, KEYS.library(user.id), library);
              return library;
            } catch (err) {
              const kept = keptLibrary(storage, user.id);
              if (kept) return kept;
              throw err;
            }
          },
          { freshForMs: LIBRARY_FRESH_MS },
        );
        running.current = sync;
        sync.start();
        setStage({ name: 'ready', user, store, sync, household });
      };

      // A device that has opened the record before shows what it kept at once, and checks
      // with the record behind the scenes. Nobody waits on the internet to log a medicine.
      const kept = keptHousehold(storage, user.id);
      if (kept) {
        const { store, sync } = make(kept);
        if (sync.getState().opened) {
          show(kept, store, sync);
          try {
            const opened = await service.open();
            if (stale()) return;
            if (!opened.member) {
              shutOut(user);
            } else if (opened.household && JSON.stringify(opened.household) !== JSON.stringify(kept)) {
              // The record's own settings changed. Keep them and open again with them.
              writeJson(storage, KEYS.home(user.id), opened.household);
              void openFor(user);
            }
          } catch (err) {
            if (stale()) return;
            const kind = err instanceof BackendError ? err.kind : 'fault';
            if (kind === 'not-allowed') {
              shutOut(user);
            } else if (kind === 'signed-out') {
              // The login has ended. What is waiting to be sent stays, and goes when they sign in again.
              turn.current += 1;
              close();
              forgetRecord(user.id, false);
              await service.signOut();
            }
            // Not reachable just now: carry on with what the device kept. The app says so.
          }
          return;
        }
      }

      // The first time on this device: read the record before showing anything, so
      // nobody sees an empty diary and thinks the entries are gone.
      setStage({ name: 'opening', user });
      let household: Household;
      try {
        const opened = await service.open();
        if (stale()) return;
        if (!opened.member) {
          setStage({ name: 'not-linked', user });
          return;
        }
        if (!opened.household) {
          setStage({ name: 'cannot-open', user, why: 'not-set-up' });
          return;
        }
        household = opened.household;
      } catch (err) {
        if (stale()) return;
        const kind = err instanceof BackendError ? err.kind : 'fault';
        if (kind === 'signed-out') await service.signOut();
        else if (kind === 'not-allowed') setStage({ name: 'not-linked', user });
        else setStage({ name: 'cannot-open', user, why: kind === 'offline' ? 'offline' : 'fault' });
        return;
      }

      const { store, sync } = make(household);
      await sync.syncNow();
      if (stale()) return;
      const after = sync.getState();
      if (!after.opened) {
        if (after.trouble === 'not-allowed') setStage({ name: 'not-linked', user });
        else if (after.trouble === 'signed-out') await service.signOut();
        else setStage({ name: 'cannot-open', user, why: after.trouble === 'offline' ? 'offline' : 'fault' });
        return;
      }
      writeJson(storage, KEYS.home(user.id), household);
      show(household, store, sync);
    },
    [service, storage, close, forgetRecord, shutOut],
  );

  const enter = useCallback(
    (user: SessionUser | null): void => {
      const id = user?.id ?? null;
      if (who.current === id) return;
      who.current = id;
      if (!user) {
        turn.current += 1;
        close();
        setLibrarySource(null);
        setStage({ name: 'signed-out' });
        return;
      }
      void openFor(user);
    },
    [openFor, close],
  );

  useEffect(() => {
    let live = true;
    service
      .currentUser()
      .then((user) => {
        if (live) enter(user);
      })
      .catch(() => {
        if (live) enter(null);
      });
    const stop = service.onUserChange((user) => {
      if (live) enter(user);
    });
    return () => {
      live = false;
      stop();
      turn.current += 1;
      who.current = undefined;
      close();
    };
  }, [service, enter, close]);

  // The text size someone chose applies before they sign in as well.
  useEffect(() => {
    const size = deviceSettings(storage).textSize;
    if (size) document.documentElement.dataset.text = size;
  }, [storage]);

  const ready = stage.name === 'ready' ? stage : null;

  // While the record is open: keep the device's own settings, and act if the login stops working.
  useEffect(() => {
    if (!ready) return;
    const { store, sync, user } = ready;
    const keep = (): void => {
      const { textSize, person } = store.getState().settings;
      writeJson(storage, KEYS.device, { textSize, person });
    };
    keep();
    const stopStore = store.subscribe(keep);
    const stopSync = sync.subscribe(() => {
      const { trouble } = sync.getState();
      if (trouble === 'not-allowed') {
        shutOut(user);
      } else if (trouble === 'signed-out') {
        // What is waiting to be sent stays on the device, and goes when they sign in again.
        turn.current += 1;
        close();
        forgetRecord(user.id, false);
        void service.signOut();
      }
    });
    return () => {
      stopStore();
      stopSync();
    };
  }, [ready, service, storage, close, forgetRecord, shutOut]);

  const signOut = useCallback(async (): Promise<void> => {
    const userId = who.current;
    turn.current += 1;
    running.current?.forget();
    close();
    if (userId) forgetRecord(userId, true);
    await service.signOut();
    enter(null);
  }, [service, close, enter, forgetRecord]);

  const hosted = useMemo<HostedInfo | null>(
    () => (ready ? { email: ready.user.email, helper: ready.household.helper, sync: ready.sync, signOut } : null),
    [ready, signOut],
  );

  switch (stage.name) {
    case 'starting':
      return <Waiting words="Opening" />;
    case 'signed-out':
      return <SignIn service={service} onSignedIn={enter} />;
    case 'opening':
      return <Waiting words="Opening the family's record" />;
    case 'not-linked':
      return <NotLinked email={stage.user.email} onRetry={() => void openFor(stage.user)} onSignOut={() => void signOut()} />;
    case 'cannot-open':
      return <CannotOpen why={stage.why} onRetry={() => void openFor(stage.user)} onSignOut={() => void signOut()} />;
    case 'ready':
      return hosted ? <App key={stage.user.id} store={stage.store} preview={false} hosted={hosted} /> : null;
  }
}
