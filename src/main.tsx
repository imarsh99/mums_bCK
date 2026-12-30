import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { Store, type Seed } from './lib/store';
// The typeface is served with the app, so no page view is reported to a font service.
import '@fontsource-variable/source-sans-3/wght.css';
import './styles.css';

// Where the page is shown inside Claude, the host can hand back what was on screen before a reload.
interface HostReload {
  ready?: (start: (saved: unknown) => void) => void;
  snapshot?: (read: () => unknown) => void;
  data?: unknown;
}

declare global {
  interface Window {
    claude?: { hot?: HostReload };
  }
}

const preview = import.meta.env.VITE_PREVIEW === '1';

function deviceStorage(): Storage | null {
  try {
    const storage = window.localStorage;
    const probe = 'mums-back:probe';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

async function loadSeed(): Promise<Seed> {
  const res = await fetch('./data/seed.json');
  if (!res.ok) throw new Error(`The app's starting details did not load (${res.status}).`);
  return (await res.json()) as Seed;
}

async function start(saved: unknown): Promise<void> {
  const mount = document.getElementById('root');
  if (!mount) return;
  const root = createRoot(mount);

  if (!preview) {
    // The hosted app: a login, then the family's record.
    const { startHosted } = await import('./hosted/start');
    startHosted(root, deviceStorage());
    return;
  }

  const stage = new URLSearchParams(window.location.search).get('stage');
  if (stage) {
    const { STAGES, startStage } = await import('./hosted/stage');
    const name = STAGES.find((s) => s === stage);
    if (name) {
      startStage(root, name);
      return;
    }
  }

  try {
    const seed = await loadSeed();
    const store = new Store(seed, { storage: deviceStorage(), saved, autoSample: preview });
    window.claude?.hot?.snapshot?.(() => store.getState());
    root.render(
      <StrictMode>
        <App store={store} preview={preview} />
      </StrictMode>,
    );
  } catch {
    root.render(
      <main className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="page-title">The App Did Not Open</h1>
        <p className="mt-3">Check the internet connection, then close this page and open it again.</p>
      </main>,
    );
  }
}

const hot = window.claude?.hot;
if (hot?.ready) {
  hot.ready((saved) => {
    void start(saved);
  });
} else {
  void start(hot?.data ?? null);
}
