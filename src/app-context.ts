import { createContext, useContext } from 'react';
import type { Route } from './lib/route';
import type { Pairing } from './lib/stats';
import type { Seed, Store } from './lib/store';
import type { Sync } from './lib/sync';
import type { AppData, Medicine } from './lib/types';

/** What the screens are told when the app is hosted and someone is signed in. */
export interface HostedInfo {
  email: string;
  /** Who to ask when something is wrong with a login. */
  helper: string | null;
  sync: Sync;
  signOut: () => Promise<void>;
}

export interface AppCtx {
  store: Store;
  seed: Seed;
  data: AppData;
  /** The medicines shown on the Today page, in order. */
  meds: Medicine[];
  /** The time zone every day and clock time is worked out in. */
  tz: string;
  now: number;
  pairing: Pairing;
  preview: boolean;
  /** Null in the preview, which saves on the device and has no login. */
  hosted: HostedInfo | null;
  notify: (message: string, undo?: () => void) => void;
  go: (route: Route) => void;
  personLabel: (id: string) => string;
}

export const AppContext = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp is only for use inside the app.');
  return ctx;
}
