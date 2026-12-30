// The screens someone sees before the record is open: signing in, waiting, and the two
// ways opening can fail. They are written for a reader of eighty: one thing to do on each,
// said in plain words.

import { useState, type FormEvent, type ReactNode } from 'react';
import { APP_NAME } from '../lib/brand';
import type { Service, SessionUser, SignInFailure } from './service';

const SIGN_IN_PROBLEM: Record<SignInFailure, string> = {
  wrong: 'That email or password is not right. Check both and try again.',
  offline: 'The sign-in service cannot be reached. Check the internet connection and try again.',
  'too-many': 'Too many tries. Wait a few minutes, then try again.',
  unconfirmed: 'This login has not been switched on yet. Ask the person who set it up for you.',
  fault: 'Signing in did not work. Try again in a moment.',
};

function Frame({ children }: { children: ReactNode }): ReactNode {
  return (
    <main className="mx-auto max-w-md px-4 pt-[max(2.5rem,env(safe-area-inset-top))] pb-16">
      <p className="font-bold text-euc">{APP_NAME}</p>
      {children}
    </main>
  );
}

export function SignIn({ service, onSignedIn }: { service: Service; onSignedIn: (user: SessionUser) => void }): ReactNode {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) {
      setProblem('Type your email and your password, then press Sign In.');
      return;
    }
    setBusy(true);
    setProblem(null);
    const outcome = await service.signIn(email, password);
    if (outcome.ok) {
      onSignedIn(outcome.user);
      return;
    }
    setBusy(false);
    setProblem(SIGN_IN_PROBLEM[outcome.reason]);
  };

  return (
    <Frame>
      <h1 className="page-title mt-2">Sign In</h1>
      <p className="mt-2">This is a private record for the family. Sign in to open it.</p>
      <form className="mt-6 grid gap-5" onSubmit={(e) => void submit(e)} noValidate>
        <div>
          <label className="label" htmlFor="signin-email">
            Email
          </label>
          <input
            id="signin-email"
            name="email"
            className="field"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div>
          <label className="label" htmlFor="signin-password">
            Password
          </label>
          <input
            id="signin-password"
            name="password"
            className="field"
            type={shown ? 'text' : 'password'}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="btn btn-quiet mt-1 px-0" aria-pressed={shown} onClick={() => setShown((s) => !s)}>
            {shown ? 'Hide The Password' : 'Show The Password'}
          </button>
        </div>
        {problem && (
          <p className="urgent font-semibold" role="alert">
            {problem}
          </p>
        )}
        <button type="submit" className="btn btn-solid w-full" disabled={busy}>
          {busy ? 'Signing In' : 'Sign In'}
        </button>
      </form>
      <p className="hint mt-6">Forgotten the password? Ask the person who set this up for you.</p>
    </Frame>
  );
}

export function Waiting({ words }: { words: string }): ReactNode {
  return (
    <Frame>
      <p className="mt-6 text-[1.2rem] font-semibold" role="status">
        {words}
      </p>
    </Frame>
  );
}

export function NotLinked({
  email,
  onRetry,
  onSignOut,
}: {
  email: string;
  onRetry: () => void;
  onSignOut: () => void;
}): ReactNode {
  return (
    <Frame>
      <h1 className="page-title mt-2">This Login Is Not Linked Yet</h1>
      <p className="mt-3">
        You are signed in as <span className="font-semibold [overflow-wrap:anywhere]">{email}</span>, but this login has not been added
        to the family's record, so there is nothing to show.
      </p>
      <p className="mt-3">Ask the person who set this up to add it, then press Try Again.</p>
      <div className="mt-6 grid gap-3">
        <button type="button" className="btn btn-solid w-full" onClick={onRetry}>
          Try Again
        </button>
        <button type="button" className="btn btn-line w-full" onClick={onSignOut}>
          Sign Out
        </button>
      </div>
    </Frame>
  );
}

export type CannotOpenWhy = 'offline' | 'fault' | 'not-set-up';

const CANNOT_OPEN: Record<CannotOpenWhy, string> = {
  offline: 'The family\'s record cannot be reached. Check the internet connection, then press Try Again.',
  fault: 'Something went wrong while opening the family\'s record. Press Try Again. If it keeps happening, tell the person who set this up.',
  'not-set-up': 'The family\'s record has not been set up yet. Tell the person who set this up.',
};

export function CannotOpen({
  why,
  onRetry,
  onSignOut,
}: {
  why: CannotOpenWhy;
  onRetry: () => void;
  onSignOut: () => void;
}): ReactNode {
  return (
    <Frame>
      <h1 className="page-title mt-2">The Record Did Not Open</h1>
      <p className="mt-3">{CANNOT_OPEN[why]}</p>
      <div className="mt-6 grid gap-3">
        <button type="button" className="btn btn-solid w-full" onClick={onRetry}>
          Try Again
        </button>
        <button type="button" className="btn btn-line w-full" onClick={onSignOut}>
          Sign Out
        </button>
      </div>
    </Frame>
  );
}

export function NotSetUp(): ReactNode {
  return (
    <Frame>
      <h1 className="page-title mt-2">The App Is Not Set Up Yet</h1>
      <p className="mt-3">This copy of the app has not been told where the family's record is kept.</p>
    </Frame>
  );
}
