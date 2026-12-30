// What the hosted app needs from wherever the family's record is kept: a login, the
// record's own settings, the record itself and the library. The app is written against
// this, so the real service (Supabase) and the stand-in the tests use are interchangeable.

import type { Person } from '../lib/store';
import type { Backend } from '../lib/sync';
import type { Library } from '../lib/types';

export interface SessionUser {
  id: string;
  email: string;
}

export type SignInFailure =
  /** The email or the password is not right. */
  | 'wrong'
  /** The sign-in service could not be reached. */
  | 'offline'
  /** Too many tries in a short time. */
  | 'too-many'
  /** The login exists but its email was never confirmed. */
  | 'unconfirmed'
  | 'fault';

export type SignInOutcome = { ok: true; user: SessionUser } | { ok: false; reason: SignInFailure };

/** The record's own settings. They are data, read after sign-in, and never part of the code. */
export interface Household {
  appName: string;
  timeZone: string;
  people: Person[];
  /** Who to ask when something is wrong with a login. */
  helper: string | null;
}

export interface Opened {
  /** Null when this login is not part of the family's record. */
  member: { displayName: string | null; role: 'owner' | 'family' } | null;
  household: Household | null;
}

export interface Service {
  /** The login this device remembers, if it has one. */
  currentUser(): Promise<SessionUser | null>;
  /** Told whenever the login on this device changes, including when it ends. */
  onUserChange(listener: (user: SessionUser | null) => void): () => void;
  signIn(email: string, password: string): Promise<SignInOutcome>;
  /** Ends the login on this device only. */
  signOut(): Promise<void>;
  /** Who this login is in the family's record. Throws a BackendError if the record cannot be reached. */
  open(): Promise<Opened>;
  readonly backend: Backend;
  /** Throws a BackendError if the library cannot be read. */
  library(): Promise<Library>;
}
