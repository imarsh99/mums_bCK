import { createContext, useContext } from 'react';
import type { Route } from './lib/route';
import type { Pairing } from './lib/stats';
import type { Seed, Store } from './lib/store';
import type { AppData, Medicine } from './lib/types';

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
