import { useState, type ReactNode } from 'react';
import { useApp } from '../app-context';
import { addDays, dayKey, relativeDay, timeFieldValue, zonedToUtc } from '../lib/time';

/** Picks a day and a clock time in the home time zone. A time that has not happened yet is refused. */
export function TimePick({
  idBase,
  initial,
  saveLabel,
  onSave,
}: {
  idBase: string;
  initial: string;
  saveLabel: string;
  onSave: (at: string) => void;
}): ReactNode {
  const { store, tz, now } = useApp();
  const today = dayKey(now, tz);
  const startDay = dayKey(initial, tz);
  const days = [...new Set([today, addDays(today, -1), startDay])].sort().reverse();

  const [day, setDay] = useState(startDay);
  const [time, setTime] = useState(() => timeFieldValue(initial, tz));
  const [error, setError] = useState<string | null>(null);

  const save = (): void => {
    const match = /^(\d{1,2}):(\d{2})/.exec(time);
    if (!match) {
      setError('Choose a time first.');
      return;
    }
    const at = zonedToUtc(day, Number(match[1]), Number(match[2]), tz);
    if (at.getTime() > store.clock() + 60_000) {
      setError('That time has not happened yet. Choose an earlier one.');
      return;
    }
    setError(null);
    onSave(at.toISOString());
  };

  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor={`${idBase}-day`}>
            Day
          </label>
          <select id={`${idBase}-day`} className="field" value={day} onChange={(e) => setDay(e.target.value)}>
            {days.map((d) => (
              <option key={d} value={d}>
                {relativeDay(d, today)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor={`${idBase}-time`}>
            Time
          </label>
          <input
            id={`${idBase}-time`}
            className="field tnum"
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <p className="mt-2 font-semibold text-crit" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="btn btn-solid mt-4 w-full" onClick={save}>
        {saveLabel}
      </button>
    </div>
  );
}
