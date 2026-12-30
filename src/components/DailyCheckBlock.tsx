import type { ReactNode } from 'react';
import { useApp } from '../app-context';
import type { DailyCheck, Sleep } from '../lib/types';
import { Choice } from './ui';

const YES_NO = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

/** Five quick answers about a day. Every one can be left blank. */
export function DailyCheckBlock({ day }: { day: string }): ReactNode {
  const { data, store } = useApp();
  const check: DailyCheck = data.checks[day] ?? {};
  const set = (patch: Partial<DailyCheck>): void => store.setCheck(day, patch);

  return (
    <div className="grid gap-5">
      <Choice<number>
        legend="Walking"
        options={[
          { value: 0, label: 'None' },
          { value: 5, label: '5 Min' },
          { value: 10, label: '10 Min' },
          { value: 20, label: '20 Min' },
          { value: 30, label: '30 Min Or More' },
        ]}
        value={check.walkMin}
        onChange={(walkMin) => set({ walkMin })}
      />
      <Choice<Sleep>
        legend="Sleep Last Night"
        options={[
          { value: 'bad', label: 'Bad' },
          { value: 'ok', label: 'OK' },
          { value: 'good', label: 'Good' },
        ]}
        value={check.sleep}
        onChange={(sleep) => set({ sleep })}
      />
      <Choice<boolean> legend="Bowels Opened" options={YES_NO} value={check.bowels} onChange={(bowels) => set({ bowels })} />
      <Choice<boolean> legend="Dizzy Or Drowsy" options={YES_NO} value={check.dizzy} onChange={(dizzy) => set({ dizzy })} />
      <Choice<boolean> legend="A Fall Or Near Fall" options={YES_NO} value={check.fall} onChange={(fall) => set({ fall })} />
    </div>
  );
}
