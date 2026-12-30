// @vitest-environment node
//
// The rule that keeps a failed renewal of the hourly pass from being mistaken for a sign
// out. The sign-in library is stood in for by the two answers the rule asks it for.

import { AuthApiError, AuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { withPass } from '../src/hosted/supabase';
import { BackendError } from '../src/lib/sync';

type Answer = { data: { session: object | null }; error: Error | null };

function library(session: Answer, renewal: { error: Error | null } = { error: null }): { client: SupabaseClient; renewals: () => number } {
  let renewals = 0;
  const client = {
    auth: {
      getSession: async () => session,
      refreshSession: async () => {
        renewals += 1;
        return renewal;
      },
    },
  } as unknown as SupabaseClient;
  return { client, renewals: () => renewals };
}

const signedIn: Answer = { data: { session: { access_token: 'a-pass' } }, error: null };
const unreachable = new AuthRetryableFetchError('Failed to fetch', 0);
const ended = new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found');

async function kindOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (err) {
    return err instanceof BackendError ? err.kind : `not a BackendError: ${String(err)}`;
  }
  return 'no error';
}

describe('asking the database with a login\'s pass', () => {
  it('runs the request when there is a pass', async () => {
    const { client } = library(signedIn);
    expect(await withPass(client, async () => 'answer')).toBe('answer');
  });

  it('does not send anything, and says offline, when the pass could not be renewed for want of a connection', async () => {
    const { client } = library({ data: { session: null }, error: unreachable });
    let sent = false;
    const kind = await kindOf(
      withPass(client, async () => {
        sent = true;
      }),
    );
    expect(kind).toBe('offline');
    expect(sent).toBe(false);
  });

  it('says signed out when there is simply no login on the device', async () => {
    const { client } = library({ data: { session: null }, error: null });
    let sent = false;
    const kind = await kindOf(
      withPass(client, async () => {
        sent = true;
      }),
    );
    expect(kind).toBe('signed-out');
    expect(sent).toBe(false);
  });

  it('renews the pass once when the database refuses it, and asks to be tried again', async () => {
    const { client, renewals } = library(signedIn);
    const kind = await kindOf(
      withPass(client, async () => {
        throw new BackendError('signed-out');
      }),
    );
    expect(kind).toBe('offline');
    expect(renewals()).toBe(1);
  });

  it('says signed out only when the sign-in service says the login cannot be renewed', async () => {
    const gone = library(signedIn, { error: ended });
    expect(await kindOf(withPass(gone.client, async () => Promise.reject(new BackendError('signed-out'))))).toBe('signed-out');

    const noConnection = library(signedIn, { error: unreachable });
    expect(await kindOf(withPass(noConnection.client, async () => Promise.reject(new BackendError('signed-out'))))).toBe('offline');
  });

  it('leaves every other failure as it is', async () => {
    const { client, renewals } = library(signedIn);
    expect(await kindOf(withPass(client, async () => Promise.reject(new BackendError('not-allowed'))))).toBe('not-allowed');
    expect(await kindOf(withPass(client, async () => Promise.reject(new BackendError('offline'))))).toBe('offline');
    expect(renewals()).toBe(0);
  });
});
