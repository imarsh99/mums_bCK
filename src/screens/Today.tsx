import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useApp } from '../app-context';
import { DailyCheckBlock } from '../components/DailyCheckBlock';
import { DayChart } from '../components/DayChart';
import { EntryList } from '../components/Entries';
import { TimePick } from '../components/TimePick';
import { PAIN, Sheet, Tablet, TONE } from '../components/ui';
import { lastDoseOf, lastLoggedPhrase, medName, painBand, whenNeededIds } from '../lib/describe';
import { pairRelief, sortEvents } from '../lib/stats';
import { ago, dayKey, deviceZone, formatDay, formatTime, span, zoneLabel } from '../lib/time';
import type { DoseEvent, Medicine } from '../lib/types';

/** Pressing the same medicine again inside this long asks whether it is a second one. */
const DOUBLE_LOG_MS = 20 * 60_000;
const EARLIER = [
  { min: 15, label: '15 Min Ago' },
  { min: 30, label: '30 Min Ago' },
  { min: 60, label: '1 Hour Ago' },
  { min: 120, label: '2 Hours Ago' },
];
const SCORES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function Today(): ReactNode {
  const { data, store, seed, meds, tz, now, notify, personLabel } = useApp();
  const today = dayKey(now, tz);
  const [earlier, setEarlier] = useState<Medicine | null>(null);
  const [guard, setGuard] = useState<{ med: Medicine; last: DoseEvent } | null>(null);
  const [note, setNote] = useState('');

  const todays = useMemo(
    () => sortEvents(data.events.filter((e) => dayKey(e.at, tz) === today)).reverse(),
    [data.events, tz, today],
  );

  const saveDose = (med: Medicine, at?: string): void => {
    const ev = store.addEvent({ type: 'dose', medId: med.id, at });
    notify(`${med.name} logged at ${formatTime(ev.at, tz)}.`, () => store.removeEvent(ev.id));
  };

  const tookNow = (med: Medicine): void => {
    const at = store.clock();
    const last = lastDoseOf(store.getState().events, med.id, at);
    if (last && at - Date.parse(last.at) < DOUBLE_LOG_MS) setGuard({ med, last });
    else saveDose(med);
  };

  const savePain = (score: number): void => {
    const ev = store.addEvent({ type: 'pain', score });
    notify(`Pain ${score} logged at ${formatTime(ev.at, tz)}.`, () => store.removeEvent(ev.id));
  };

  const saveRelief = (kind: 'working' | 'wearing_off'): void => {
    const ev = store.addEvent({ type: 'relief', kind });
    const state = store.getState();
    const joined = pairRelief(state.events, tz, whenNeededIds(state.medicines));
    let message: string;
    if (kind === 'working') {
      const onset = joined.onsetByWorking.get(ev.id);
      message = onset
        ? `Logged. That is ${span(onset.ms)} after ${medName(state.medicines, onset.medId)}.`
        : 'Logged that the medicine is working.';
    } else {
      const relief = joined.spanByWearing.get(ev.id);
      message = relief ? `Logged. Relief lasted ${span(relief.ms)}.` : 'Logged that it is wearing off.';
    }
    notify(message, () => store.removeEvent(ev.id));
  };

  const saveNote = (e: FormEvent): void => {
    e.preventDefault();
    const text = note.trim();
    if (!text) return;
    const ev = store.addEvent({ type: 'note', text });
    setNote('');
    notify('Note saved.', () => store.removeEvent(ev.id));
  };

  const people = seed.people;
  const nextPerson = (): void => {
    const i = people.findIndex((p) => p.id === data.settings.person);
    const next = people[(i + 1) % people.length];
    if (!next) return;
    store.setSettings({ person: next.id });
    notify(`${next.label} is logging now.`);
  };

  const awayFromHome = deviceZone() !== tz;

  return (
    <>
      <header>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <p className="font-bold text-euc">{seed.appName}</p>
          {people.length > 1 && (
            <button type="button" className="btn btn-line min-h-[2.75rem] px-3 py-1 text-[0.9rem]" onClick={nextPerson}>
              {personLabel(data.settings.person)} Is Logging
            </button>
          )}
        </div>
        <h1 className="page-title mt-2">{formatDay(today)}</h1>
        {awayFromHome && <p className="hint mt-1">Times are on {zoneLabel(tz)} time.</p>}
      </header>

      {store.hasSample() && (
        <div className="notice mt-4">
          <p>These are invented sample entries, so you can see how a week looks.</p>
          <button
            type="button"
            className="btn btn-line mt-3"
            onClick={() => {
              store.clearSample();
              notify('Sample entries cleared.', () => store.loadSample());
            }}
          >
            Clear The Sample Entries
          </button>
        </div>
      )}

      <div className="mt-5">
        <DayChart day={today} legend />
      </div>

      <section className="sec" aria-labelledby="sec-medicines">
        <h2 id="sec-medicines" className="sec-title">
          Medicines
        </h2>
        {meds.length === 0 ? (
          <p className="mt-3">
            No medicines are set up yet. Add them on the <a className="font-semibold text-euc underline" href="#about">About page</a>.
          </p>
        ) : (
          <ul className="mt-1">
            {meds.map((med) => {
              const last = lastDoseOf(data.events, med.id, now);
              return (
                <li key={med.id} className="border-b border-line py-4 last:border-b-0">
                  <div className="flex items-start gap-3">
                    <span className={`mt-0.5 ${TONE[med.tone].text}`}>
                      <Tablet shape={med.shape} className="h-8 w-8" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="text-[1.15rem] leading-snug font-bold">{med.name}</h3>
                      <p className="hint">
                        {med.role === 'breakthrough' ? 'Taken when needed' : 'Taken regularly'}
                        {med.dose ? `. ${med.dose}` : ''}
                      </p>
                      <p className="tnum mt-1 font-semibold">{lastLoggedPhrase(last, now, tz)}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-3">
                    <button
                      type="button"
                      className={`btn min-w-[9rem] flex-1 ${TONE[med.tone].solid}`}
                      aria-label={`I took ${med.name} now`}
                      onClick={() => tookNow(med)}
                    >
                      I Took This Now
                    </button>
                    <button
                      type="button"
                      className="btn btn-line"
                      aria-label={`I took ${med.name} earlier`}
                      onClick={() => setEarlier(med)}
                    >
                      Took It Earlier
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="sec" aria-labelledby="sec-pain">
        <h2 id="sec-pain" className="sec-title">
          Pain Right Now
        </h2>
        <p className="hint mt-1">0 is no pain. 10 is the worst you can imagine.</p>
        <div className="mt-3 grid grid-cols-6 gap-2">
          {SCORES.map((score) => (
            <button
              key={score}
              type="button"
              className="tnum relative flex min-h-[3.4rem] items-center justify-center overflow-hidden rounded-xl border-2 border-rule bg-surface text-[1.3rem] font-bold hover:border-ink"
              aria-label={`Pain ${score} out of 10`}
              onClick={() => savePain(score)}
            >
              {score}
              <span className={`absolute inset-x-0 bottom-0 h-1.5 ${PAIN[painBand(score)].bar}`} aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>

      <section className="sec" aria-labelledby="sec-relief">
        <h2 id="sec-relief" className="sec-title">
          Relief
        </h2>
        <p className="hint mt-1">Press when you feel the medicine working, and again when the pain starts to come back.</p>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button type="button" className="btn bg-good text-white" onClick={() => saveRelief('working')}>
            It's Working
          </button>
          <button type="button" className="btn border-ink bg-surface" onClick={() => saveRelief('wearing_off')}>
            It's Wearing Off
          </button>
        </div>
      </section>

      <section className="sec" aria-labelledby="sec-entries">
        <h2 id="sec-entries" className="sec-title">
          Today's Entries
        </h2>
        {todays.length === 0 ? (
          <p className="mt-3">Nothing logged yet today.</p>
        ) : (
          <div className="mt-3">
            <EntryList events={todays} />
          </div>
        )}
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={saveNote}>
          <div className="min-w-[12rem] flex-1">
            <label className="label" htmlFor="note-text">
              Add A Note
            </label>
            <input
              id="note-text"
              className="field"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything worth remembering"
              autoComplete="off"
            />
          </div>
          <button type="submit" className="btn btn-line" disabled={note.trim() === ''}>
            Save Note
          </button>
        </form>
      </section>

      <section className="sec" aria-labelledby="sec-check">
        <h2 id="sec-check" className="sec-title">
          End Of Day
        </h2>
        <p className="hint mt-1 mb-4">Five quick answers. Skip any you like.</p>
        <DailyCheckBlock day={today} />
      </section>

      <footer className="mt-10 border-t border-line pt-4">
        <p className="hint">This app keeps a record of what happened. It does not give medical advice.</p>
        <a className="btn btn-danger mt-3" href="#read-warning-signs">
          Warning Signs: When To Get Help Now
        </a>
      </footer>

      {earlier && (
        <Sheet title={`When Did You Take ${earlier.name}?`} onClose={() => setEarlier(null)}>
          <div className="flex flex-wrap gap-2">
            {EARLIER.map((opt) => (
              <button
                key={opt.min}
                type="button"
                className="chip"
                onClick={() => {
                  saveDose(earlier, new Date(store.clock() - opt.min * 60_000).toISOString());
                  setEarlier(null);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <h3 className="mt-5 mb-2 text-[1.1rem] font-bold">Or Choose The Time</h3>
          <TimePick
            idBase="earlier"
            initial={new Date(now).toISOString()}
            saveLabel="Save This Time"
            onSave={(at) => {
              saveDose(earlier, at);
              setEarlier(null);
            }}
          />
        </Sheet>
      )}

      {guard && (
        <Sheet title="Already Logged A Moment Ago" onClose={() => setGuard(null)}>
          <p>
            {guard.med.name} was logged at {formatTime(guard.last.at, tz)}, {ago(Math.max(0, now - Date.parse(guard.last.at))).toLowerCase()}.
            Is this the same one, or another one?
          </p>
          <div className="mt-4 grid gap-3">
            <button type="button" className="btn btn-solid" onClick={() => setGuard(null)}>
              The Same One. Do Not Log It Again
            </button>
            <button
              type="button"
              className="btn btn-line"
              onClick={() => {
                saveDose(guard.med);
                setGuard(null);
              }}
            >
              Another One. Log It
            </button>
          </div>
        </Sheet>
      )}
    </>
  );
}
