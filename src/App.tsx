import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppContext, type AppCtx, type HostedInfo } from './app-context';
import { SyncNotice } from './components/SyncNotice';
import { IconAbout, IconHistory, IconLibrary, IconToday } from './components/ui';
import { activeMeds, whenNeededIds } from './lib/describe';
import { tabOf, toHash, useRoute, type Route, type Tab } from './lib/route';
import { pairRelief } from './lib/stats';
import type { Store } from './lib/store';
import { resolveZone } from './lib/time';
import { About } from './screens/About';
import { DayScreen, History, Summary } from './screens/History';
import { LibraryScreen, ReadScreen } from './screens/Library';
import { Today } from './screens/Today';

interface Toast {
  id: number;
  message: string;
  undo: (() => void) | null;
}

/** The time now, refreshed every half minute and whenever something is logged. */
function useNow(store: Store): number {
  const [now, setNow] = useState(() => store.clock());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(store.clock()), 30_000);
    const stop = store.subscribe(() => setNow(store.clock()));
    return () => {
      window.clearInterval(timer);
      stop();
    };
  }, [store]);
  return now;
}

function Screen({ route }: { route: Route }): ReactNode {
  switch (route.name) {
    case 'today':
      return <Today />;
    case 'history':
      return <History />;
    case 'day':
      return <DayScreen day={route.day} />;
    case 'summary':
      return <Summary />;
    case 'library':
      return <LibraryScreen />;
    case 'read':
      return <ReadScreen slug={route.slug} />;
    case 'about':
      return <About />;
  }
}

const TABS: { tab: Tab; label: string; route: Route; icon: (p: { className?: string }) => ReactNode }[] = [
  { tab: 'today', label: 'Today', route: { name: 'today' }, icon: IconToday },
  { tab: 'history', label: 'History', route: { name: 'history' }, icon: IconHistory },
  { tab: 'library', label: 'Library', route: { name: 'library' }, icon: IconLibrary },
  { tab: 'about', label: 'About', route: { name: 'about' }, icon: IconAbout },
];

function BottomNav({ route }: { route: Route }): ReactNode {
  const current = tabOf(route);
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 border-t-2 border-ink bg-surface pb-[env(safe-area-inset-bottom)]">
      <ul className="mx-auto grid max-w-2xl grid-cols-4">
        {TABS.map((t) => {
          const active = t.tab === current;
          const Icon = t.icon;
          return (
            <li key={t.tab}>
              <a
                href={`#${toHash(t.route)}`}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[4rem] flex-col items-center justify-center gap-0.5 text-[0.85rem] ${active ? 'bg-euc-tint font-bold text-euc-deep' : 'font-semibold text-ink-2'}`}
              >
                <Icon className="h-6 w-6" />
                {t.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function App({
  store,
  preview,
  hosted = null,
}: {
  store: Store;
  preview: boolean;
  hosted?: HostedInfo | null;
}): ReactNode {
  const data = useSyncExternalStore(store.subscribe, store.getState);
  const [route, go] = useRoute();
  const now = useNow(store);
  const tz = resolveZone(data.settings.timeZone);
  const pairing = useMemo(
    () => pairRelief(data.events, tz, whenNeededIds(data.medicines)),
    [data.events, data.medicines, tz],
  );
  const meds = useMemo(() => activeMeds(data.medicines), [data.medicines]);

  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((message: string, undo?: () => void): void => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, undo: undo ?? null });
    toastTimer.current = window.setTimeout(() => setToast(null), undo ? 9_000 : 5_000);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  useEffect(() => {
    document.documentElement.dataset.text = data.settings.textSize;
  }, [data.settings.textSize]);
  useEffect(() => {
    document.title = store.seed.appName;
  }, [store]);

  const personLabel = useCallback(
    (id: string): string => store.seed.people.find((p) => p.id === id)?.label ?? 'Someone',
    [store],
  );

  const ctx = useMemo<AppCtx>(
    () => ({ store, seed: store.seed, data, meds, tz, now, pairing, preview, hosted, notify, go, personLabel }),
    [store, data, meds, tz, now, pairing, preview, hosted, notify, go, personLabel],
  );

  return (
    <AppContext.Provider value={ctx}>
      <main className="mx-auto max-w-2xl px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-36">
        {hosted && <SyncNotice hosted={hosted} />}
        <Screen route={route} />
      </main>
      <BottomNav route={route} />
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4">
          <div
            key={toast.id}
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex w-full max-w-xl items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-white shadow-xl"
          >
            <p className="tnum min-w-0 flex-1 font-semibold">{toast.message}</p>
            {toast.undo && (
              <button
                type="button"
                className="btn shrink-0 border-white bg-ink text-white"
                onClick={() => {
                  toast.undo?.();
                  window.clearTimeout(toastTimer.current);
                  setToast(null);
                }}
              >
                Undo
              </button>
            )}
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
}
