import { useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../app-context';
import { DailyCheckBlock } from '../components/DailyCheckBlock';
import { DayChart } from '../components/DayChart';
import { EntryList } from '../components/Entries';
import { Choice } from '../components/ui';
import { copyText } from '../lib/clipboard';
import { checkSentences, whenNeededIds } from '../lib/describe';
import { daySentences, groupByDay, sortEvents, summariseDay, summariseRange, summaryLines } from '../lib/stats';
import { addDays, dayKey, formatDay, lastDays } from '../lib/time';
import type { Medicine } from '../lib/types';

function dayHeading(day: string, today: string): string {
  if (day === today) return `Today, ${formatDay(day)}`;
  if (day === addDays(today, -1)) return `Yesterday, ${formatDay(day)}`;
  return formatDay(day);
}

/** Every medicine ever listed, shown ones first, so an old entry still has its name. */
function allMeds(meds: readonly Medicine[]): Medicine[] {
  return [...meds].sort((a, b) => Number(a.archived) - Number(b.archived) || a.order - b.order);
}

export function History(): ReactNode {
  const { data, tz, now, pairing } = useApp();
  const today = dayKey(now, tz);
  const meds = useMemo(() => allMeds(data.medicines), [data.medicines]);

  const days = useMemo(() => {
    const byDay = groupByDay(data.events, tz);
    const keys = new Set<string>([...byDay.keys(), ...Object.keys(data.checks)]);
    return [...keys]
      .sort()
      .reverse()
      .slice(0, 60)
      .map((day) => summariseDay(day, byDay.get(day) ?? [], pairing, data.checks));
  }, [data.events, data.checks, tz, pairing]);

  return (
    <>
      <header>
        <h1 className="page-title">History</h1>
        <p className="hint mt-1">Each day as it was logged, newest first.</p>
      </header>
      <a className="btn btn-solid mt-4 w-full" href="#summary">
        Summary For The Specialist
      </a>

      {days.length === 0 ? (
        <p className="mt-8">Nothing has been logged yet. Entries show here as soon as you make one on the Today page.</p>
      ) : (
        days.map((d) => {
          const sentences = [...daySentences(d, meds), ...checkSentences(d.check)];
          return (
            <section key={d.day} className="sec" aria-label={formatDay(d.day)}>
              <h2 className="sec-title">{dayHeading(d.day, today)}</h2>
              <div className="mt-3">
                <DayChart day={d.day} />
              </div>
              {sentences.length > 0 && <p className="mt-2">{sentences.join(' ')}</p>}
              <a className="btn btn-quiet -ml-2" href={`#day-${d.day}`} aria-label={`Open ${formatDay(d.day)}`}>
                Open This Day
              </a>
            </section>
          );
        })
      )}
    </>
  );
}

export function DayScreen({ day }: { day: string }): ReactNode {
  const { data, tz, now } = useApp();
  const today = dayKey(now, tz);
  const events = useMemo(
    () => sortEvents(data.events.filter((e) => dayKey(e.at, tz) === day)).reverse(),
    [data.events, tz, day],
  );

  return (
    <>
      <a className="btn btn-quiet -ml-2" href="#history">
        Back To History
      </a>
      <h1 className="page-title mt-1">{dayHeading(day, today)}</h1>
      <div className="mt-4">
        <DayChart day={day} legend />
      </div>

      <section className="sec" aria-labelledby="day-entries">
        <h2 id="day-entries" className="sec-title">
          Entries
        </h2>
        {events.length === 0 ? (
          <p className="mt-3">Nothing was logged on this day.</p>
        ) : (
          <div className="mt-3">
            <EntryList events={events} />
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="day-check">
        <h2 id="day-check" className="sec-title">
          End Of Day
        </h2>
        <div className="mt-4">
          <DailyCheckBlock day={day} />
        </div>
      </section>
    </>
  );
}

const RANGES = [
  { value: 7, label: '7 Days' },
  { value: 14, label: '14 Days' },
  { value: 28, label: '28 Days' },
];

export function Summary(): ReactNode {
  const { data, seed, tz, now } = useApp();
  const [count, setCount] = useState(14);
  const [copied, setCopied] = useState<'idle' | 'done' | 'refused'>('idle');
  const today = dayKey(now, tz);
  const meds = useMemo(() => allMeds(data.medicines), [data.medicines]);

  const range = useMemo(
    () => summariseRange(lastDays(today, count), data.events, data.checks, tz, whenNeededIds(data.medicines)),
    [today, count, data.events, data.checks, data.medicines, tz],
  );
  const lines = summaryLines(range, meds);
  const logged = meds.filter((m) => range.doseTotals[m.id]);
  const active = range.perDay.filter((d) => d.events.length > 0 || d.check !== null).reverse();
  const text = [`${seed.appName}: summary of the last ${count} days`, '', ...lines].join('\n');

  const copy = async (): Promise<void> => {
    setCopied((await copyText(text)) ? 'done' : 'refused');
  };

  return (
    <>
      <a className="btn btn-quiet -ml-2" href="#history">
        Back To History
      </a>
      <h1 className="page-title mt-1">Summary For The Specialist</h1>
      <p className="hint mt-1">What was logged, in plain words, to read out or hand over at an appointment.</p>

      <div className="mt-4">
        <Choice<number>
          legend="How Far Back"
          options={RANGES}
          value={count}
          keepOne
          onChange={(v) => {
            if (v !== undefined) {
              setCount(v);
              setCopied('idle');
            }
          }}
        />
      </div>

      <section className="sec" aria-labelledby="sum-words">
        <h2 id="sum-words" className="sec-title">
          In Words
        </h2>
        <ul className="mt-3 grid gap-2">
          {lines.map((line) => (
            <li key={line} className="tnum">
              {line}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-solid mt-4 w-full" onClick={() => void copy()}>
          Copy The Summary
        </button>
        {copied === 'done' && (
          <p className="mt-2 font-semibold text-good" role="status">
            Copied. Paste it into a message or an email.
          </p>
        )}
        {copied === 'refused' && (
          <div className="mt-3">
            <label className="label" htmlFor="summary-text">
              This device would not copy it. Press and hold the text below, then choose Copy.
            </label>
            <textarea id="summary-text" className="field h-48" readOnly value={text} />
          </div>
        )}
      </section>

      {active.length > 0 && (
        <section className="sec" aria-labelledby="sum-days">
          <h2 id="sum-days" className="sec-title">
            Day By Day
          </h2>
          <div className="table-wrap mt-3">
            <table className="tnum">
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  {logged.map((m) => (
                    <th key={m.id} scope="col">
                      {m.name}
                    </th>
                  ))}
                  <th scope="col">Pain</th>
                  <th scope="col">Walking</th>
                  <th scope="col">Sleep</th>
                </tr>
              </thead>
              <tbody>
                {active.map((d) => (
                  <tr key={d.day}>
                    <td>{formatDay(d.day, 'short')}</td>
                    {logged.map((m) => (
                      <td key={m.id} data-label={m.name}>
                        {d.doses[m.id] ?? 0}
                      </td>
                    ))}
                    <td data-label="Pain">{d.pain ? (d.pain.min === d.pain.max ? d.pain.min : `${d.pain.min} to ${d.pain.max}`) : null}</td>
                    <td data-label="Walking">
                      {d.check?.walkMin === undefined ? null : d.check.walkMin >= 30 ? '30 min or more' : `${d.check.walkMin} min`}
                    </td>
                    <td data-label="Sleep">
                      {d.check?.sleep === 'ok' ? 'OK' : d.check?.sleep === 'good' ? 'Good' : d.check?.sleep === 'bad' ? 'Bad' : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
