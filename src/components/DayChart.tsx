import type { ReactNode } from 'react';
import { useApp } from '../app-context';
import { findMed, painBand } from '../lib/describe';
import { dayStart, formatDay } from '../lib/time';
import type { DoseEvent, PainEvent } from '../lib/types';
import { PAIN, Tablet, TONE } from './ui';

const DAY_MS = 86_400_000;
const OPEN_RELIEF_LIMIT_MS = 12 * 3_600_000;
const AXIS = [
  { at: 0, label: 'Midnight' },
  { at: 25, label: '6 am' },
  { at: 50, label: 'Noon' },
  { at: 75, label: '6 pm' },
];

/**
 * One day drawn as a ruled strip from midnight to midnight: a tablet mark for every dose,
 * a numbered mark for every pain score, and a band for each spell of relief.
 */
export function DayChart({ day, legend = false }: { day: string; legend?: boolean }): ReactNode {
  const { data, meds, tz, now, pairing } = useApp();
  const start = dayStart(day, tz);
  const end = start + DAY_MS;
  const place = (ms: number): number => Math.min(100, Math.max(0, ((ms - start) / DAY_MS) * 100));
  const inDay = (at: string): boolean => {
    const t = Date.parse(at);
    return t >= start && t < end;
  };

  const doses = data.events.filter((e): e is DoseEvent => e.type === 'dose' && inDay(e.at));
  const pains = data.events.filter((e): e is PainEvent => e.type === 'pain' && inDay(e.at));
  const bands = pairing.spans
    .filter((s) => s.endMs > start && s.startMs < end)
    .map((s) => ({ key: s.workingId, left: place(s.startMs), right: place(s.endMs), open: false }));

  const isToday = now >= start && now < end;
  const open = pairing.open;
  if (open && isToday && now - open.startMs <= OPEN_RELIEF_LIMIT_MS) {
    bands.push({ key: `${open.workingId}-open`, left: place(open.startMs), right: place(now), open: true });
  }

  const described = `Chart of ${formatDay(day)}. ${doses.length} medicine ${doses.length === 1 ? 'entry' : 'entries'}, ${pains.length} pain ${pains.length === 1 ? 'score' : 'scores'}, ${bands.length} ${bands.length === 1 ? 'spell' : 'spells'} of relief.`;

  return (
    <figure className="m-0">
      <div className="chart h-[5.75rem]" role="img" aria-label={described}>
        {bands.map((b) => (
          <span
            key={b.key}
            className={`absolute inset-y-0 bg-relief ${b.open ? 'border-r-2 border-dashed border-good' : ''}`}
            style={{ left: `${b.left}%`, width: `${Math.max(0.6, b.right - b.left)}%` }}
          />
        ))}
        {doses.map((d) => {
          const med = findMed(data.medicines, d.medId);
          return (
            <span
              key={d.id}
              className={`absolute top-2 -translate-x-1/2 ${med ? TONE[med.tone].text : 'text-ink-2'}`}
              style={{ left: `${place(Date.parse(d.at))}%` }}
            >
              <Tablet shape={med?.shape ?? 'round'} className="h-6 w-6 drop-shadow-[0_0_1px_#fff]" />
            </span>
          );
        })}
        {pains.map((p) => (
          <span
            key={p.id}
            className={`tnum absolute bottom-2 flex h-6 min-w-6 -translate-x-1/2 items-center justify-center rounded-full border-2 px-0.5 text-[0.72rem] leading-none font-bold ${PAIN[painBand(p.score)].chip}`}
            style={{ left: `${place(Date.parse(p.at))}%` }}
          >
            {p.score}
          </span>
        ))}
        {isToday && <span className="absolute inset-y-0 w-[3px] -translate-x-1/2 bg-wattle" style={{ left: `${place(now)}%` }} />}
      </div>
      <div className="relative mt-1 h-5 text-[0.78rem] text-ink-2" aria-hidden="true">
        {AXIS.map((a) => (
          <span key={a.label} className="absolute pl-1" style={{ left: `${a.at}%` }}>
            {a.label}
          </span>
        ))}
      </div>
      {legend && (
        <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.85rem] text-ink-2">
          {meds.map((m) => (
            <span key={m.id} className="inline-flex items-center gap-1.5">
              <span className={TONE[m.tone].text}>
                <Tablet shape={m.shape} className="h-4 w-4" />
              </span>
              {m.name}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span className={`tnum inline-flex h-5 w-5 items-center justify-center rounded-full border-2 text-[0.65rem] font-bold ${PAIN.mid.chip}`}>5</span>
            Pain score
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-4 w-6 rounded-sm bg-relief" />
            Relief
          </span>
          {isToday && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-4 w-[3px] bg-wattle" />
              Now
            </span>
          )}
        </figcaption>
      )}
    </figure>
  );
}
