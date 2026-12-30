// Says so, plainly, whenever this device and the family's record are not in step.
// It shows nothing while everything is saved.

import { useSyncExternalStore, type ReactNode } from 'react';
import { useApp, type HostedInfo } from '../app-context';
import { formatTime } from '../lib/time';

/** A dropped connection that mends itself within this long is not worth a notice. */
const QUIET_MS = 2 * 60_000;

function changes(n: number): string {
  return n === 1 ? '1 change' : `${n} changes`;
}

export function SyncNotice({ hosted }: { hosted: HostedInfo }): ReactNode {
  const { now, tz } = useApp();
  const state = useSyncExternalStore(hosted.sync.subscribe, hosted.sync.getState);
  const helper = hosted.helper ?? 'the person who set this up';
  const retry = (
    <button type="button" className="btn btn-line mt-3" disabled={state.busy} onClick={() => void hosted.sync.syncNow()}>
      {state.busy ? 'Trying' : 'Try Again Now'}
    </button>
  );

  if (state.refused > 0) {
    return (
      <div className="urgent mb-5" role="status">
        <p className="font-bold">Not Saved</p>
        <p className="mt-1">
          {changes(state.refused)} made here could not be saved to the family's record. {state.refused === 1 ? 'It is' : 'They are'}{' '}
          still on this device. Tell {helper}.
        </p>
      </div>
    );
  }

  if (state.trouble === null) return null;

  if (state.pending > 0) {
    return (
      <div className="notice mb-5" role="status">
        <p className="font-bold">Not Sent Yet</p>
        <p className="mt-1">
          {changes(state.pending)} made here {state.pending === 1 ? 'is' : 'are'} kept on this device and will be sent to the
          family's record when the connection is back.
        </p>
        {retry}
      </div>
    );
  }

  const stale = state.lastSynced === null || now - state.lastSynced > QUIET_MS;
  if (!stale) return null;
  return (
    <div className="notice mb-5" role="status">
      <p className="font-bold">No Connection</p>
      <p className="mt-1">
        This device cannot reach the family's record just now.
        {state.lastSynced !== null && ` You are seeing what it held at ${formatTime(state.lastSynced, tz)}.`}
      </p>
      {retry}
    </div>
  );
}
