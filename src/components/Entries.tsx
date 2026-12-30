import { useState, type ReactNode } from 'react';
import { useApp } from '../app-context';
import { describeEvent, findMed, painBand } from '../lib/describe';
import { dayKey, formatTime, relativeDay } from '../lib/time';
import type { LogEvent } from '../lib/types';
import { TimePick } from './TimePick';
import { PAIN, Sheet, Tablet, TONE } from './ui';

function Mark({ event }: { event: LogEvent }): ReactNode {
  const { data } = useApp();
  if (event.type === 'dose') {
    const med = findMed(data.medicines, event.medId);
    return (
      <span className={med ? TONE[med.tone].text : 'text-ink-2'}>
        <Tablet shape={med?.shape ?? 'round'} className="h-7 w-7" />
      </span>
    );
  }
  if (event.type === 'pain') {
    return (
      <span className={`tnum flex h-7 w-7 items-center justify-center rounded-full border-2 text-[0.8rem] font-bold ${PAIN[painBand(event.score)].chip}`}>
        {event.score}
      </span>
    );
  }
  if (event.type === 'relief') {
    return (
      <span
        className={`block h-7 w-7 rounded-md border-2 ${event.kind === 'working' ? 'border-good bg-relief' : 'border-dashed border-good bg-surface'}`}
      />
    );
  }
  return <span className="block h-7 w-7 rounded-md border-2 border-rule bg-paper" />;
}

/** The entries of a day as a ruled list. Pressing one opens it to change its time or remove it. */
export function EntryList({ events }: { events: readonly LogEvent[] }): ReactNode {
  const { data, tz, pairing, personLabel, seed } = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = openId ? data.events.find((e) => e.id === openId) ?? null : null;
  const firstPerson = seed.people[0]?.id;

  return (
    <>
      <ul className="border-t border-line">
        {events.map((e) => {
          const d = describeEvent(e, data.medicines, pairing);
          return (
            <li key={e.id} className="border-b border-line">
              <button
                type="button"
                className="flex w-full items-start gap-3 py-3 text-left"
                onClick={() => setOpenId(e.id)}
                aria-label={`${formatTime(e.at, tz)}, ${d.title}. Change or remove this entry.`}
              >
                <span className="mt-0.5 flex w-7 shrink-0 justify-center" aria-hidden="true">
                  <Mark event={e} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="tnum font-bold">{formatTime(e.at, tz)}</span>
                    <span className="text-[0.9rem] font-semibold text-euc underline underline-offset-4">Change</span>
                  </span>
                  <span className="block leading-snug break-words">{d.title}</span>
                  {(d.detail || e.by !== firstPerson || e.sample) && (
                    <span className="hint block">
                      {[d.detail, e.by !== firstPerson ? `Logged by ${personLabel(e.by)}` : null, e.sample ? 'Sample' : null]
                        .filter(Boolean)
                        .join('. ')}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {open && <EntrySheet event={open} onClose={() => setOpenId(null)} />}
    </>
  );
}

function EntrySheet({ event, onClose }: { event: LogEvent; onClose: () => void }): ReactNode {
  const { store, data, tz, now, pairing, notify, personLabel } = useApp();
  const [confirming, setConfirming] = useState(false);
  const d = describeEvent(event, data.medicines, pairing);
  const today = dayKey(now, tz);

  return (
    <Sheet title={d.title} onClose={onClose}>
      <p className="tnum">
        {relativeDay(dayKey(event.at, tz), today)} at {formatTime(event.at, tz)}. Logged by {personLabel(event.by)}.
      </p>
      <h3 className="mt-5 mb-2 text-[1.1rem] font-bold">Change The Time</h3>
      <TimePick
        idBase="entry"
        initial={event.at}
        saveLabel="Save The New Time"
        onSave={(at) => {
          store.setEventTime(event.id, at);
          notify('Time changed.', () => store.setEventTime(event.id, event.at));
          onClose();
        }}
      />
      <div className="mt-6 border-t border-line pt-4">
        {confirming ? (
          <>
            <p className="font-semibold">Remove this entry?</p>
            <div className="mt-3 flex gap-3">
              <button
                type="button"
                className="btn btn-danger flex-1"
                onClick={() => {
                  store.removeEvent(event.id);
                  notify('Entry removed.', () => store.restoreEvent(event));
                  onClose();
                }}
              >
                Yes, Remove It
              </button>
              <button type="button" className="btn btn-line flex-1" onClick={() => setConfirming(false)}>
                Keep It
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="btn btn-danger w-full" onClick={() => setConfirming(true)}>
            Remove This Entry
          </button>
        )}
      </div>
    </Sheet>
  );
}
