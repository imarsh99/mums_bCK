import { useState, type FormEvent, type ReactNode } from 'react';
import { useApp } from '../app-context';
import { Choice, SHAPE_LABEL, Sheet, Tablet, TONE } from '../components/ui';
import { copyText } from '../lib/clipboard';
import { zoneLabel } from '../lib/time';
import type { MedRole, MedShape, MedTone } from '../lib/types';

interface MedDraft {
  id?: string;
  name: string;
  role: MedRole;
  shape: MedShape;
  tone: MedTone;
  dose: string;
  archived: boolean;
}

const NEW_MED: MedDraft = { name: '', role: 'regular', shape: 'round', tone: 'euc', dose: '', archived: false };
const SHAPES: MedShape[] = ['round', 'oblong', 'capsule', 'diamond'];
const TONES: MedTone[] = ['euc', 'plum', 'harbour'];

export function About(): ReactNode {
  const { data, store, seed, preview, notify } = useApp();
  const [medDraft, setMedDraft] = useState<MedDraft | null>(null);
  const [addingAppointment, setAddingAppointment] = useState(false);
  const [erasing, setErasing] = useState(false);

  const meds = [...data.medicines].sort((a, b) => Number(a.archived) - Number(b.archived) || a.order - b.order);

  const copyEverything = async (): Promise<void> => {
    const ok = await copyText(store.exportText());
    notify(ok ? 'Copied. Paste it somewhere safe to keep a copy.' : 'This device would not copy it.');
  };

  return (
    <>
      <header>
        <h1 className="page-title">About</h1>
        <p className="hint mt-1">The medicines, appointments and settings behind {seed.appName}.</p>
      </header>

      {preview && (
        <p className="notice mt-4">
          This is a preview. Entries are saved on this device only. Logins for the family and shared records come when
          the app is hosted.
        </p>
      )}

      <section className="sec" aria-labelledby="about-meds">
        <h2 id="about-meds" className="sec-title">
          Medicines
        </h2>
        <p className="hint mt-1">Type each dose exactly as the pharmacy label says. This app never suggests a dose.</p>
        <ul className="mt-2">
          {meds.map((m) => (
            <li key={m.id} className="flex items-center gap-3 border-b border-line py-3">
              <span className={m.archived ? 'text-ink-2 opacity-50' : TONE[m.tone].text}>
                <Tablet shape={m.shape} className="h-7 w-7" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="leading-snug font-bold">{m.name}</p>
                <p className="hint">
                  {m.archived ? 'Not shown on the Today page' : m.role === 'breakthrough' ? 'Taken when needed' : 'Taken regularly'}
                  {m.dose ? `. ${m.dose}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-line shrink-0"
                aria-label={`Change ${m.name}`}
                onClick={() => setMedDraft({ id: m.id, name: m.name, role: m.role, shape: m.shape, tone: m.tone, dose: m.dose, archived: m.archived })}
              >
                Change
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-solid mt-4" onClick={() => setMedDraft({ ...NEW_MED })}>
          Add A Medicine
        </button>
      </section>

      <section className="sec" aria-labelledby="about-appts">
        <h2 id="about-appts" className="sec-title">
          Appointments
        </h2>
        {data.appointments.length === 0 ? (
          <p className="mt-3">No appointments are listed.</p>
        ) : (
          <ul className="mt-2">
            {data.appointments.map((a) => (
              <li key={a.id} className="flex items-start gap-3 border-b border-line py-3">
                <div className="min-w-0 flex-1">
                  <p className="leading-snug font-bold">{a.title}</p>
                  <p>{a.when}</p>
                  {a.note && <p className="hint">{a.note}</p>}
                </div>
                <button
                  type="button"
                  className="btn btn-line shrink-0"
                  aria-label={`Remove ${a.title}`}
                  onClick={() => {
                    store.removeAppointment(a.id);
                    notify('Appointment removed.', () => store.saveAppointment(a));
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn btn-solid mt-4" onClick={() => setAddingAppointment(true)}>
          Add An Appointment
        </button>
      </section>

      <section className="sec" aria-labelledby="about-records">
        <h2 id="about-records" className="sec-title">
          Records
        </h2>
        <p className="mt-3">
          Scans, letters and test results will be kept here once the app has its own secure login. Nothing is stored
          here yet.
        </p>
      </section>

      <section className="sec" aria-labelledby="about-settings">
        <h2 id="about-settings" className="sec-title">
          Settings
        </h2>
        <div className="mt-4 grid gap-5">
          <Choice<'standard' | 'larger'>
            legend="Text Size"
            options={[
              { value: 'standard', label: 'Standard' },
              { value: 'larger', label: 'Larger' },
            ]}
            value={data.settings.textSize}
            keepOne
            onChange={(v) => v && store.setSettings({ textSize: v })}
          />
          {seed.people.length > 1 && (
            <Choice<string>
              legend="Who Is Logging On This Device"
              options={seed.people.map((p) => ({ value: p.id, label: p.label }))}
              value={data.settings.person}
              keepOne
              onChange={(v) => v && store.setSettings({ person: v })}
            />
          )}
          <Choice<string>
            legend="Clock"
            options={[
              { value: seed.timeZone, label: `${zoneLabel(seed.timeZone)} Time` },
              { value: 'device', label: "This Device's Time" },
            ]}
            value={data.settings.timeZone}
            keepOne
            onChange={(v) => v && store.setSettings({ timeZone: v })}
          />
        </div>
      </section>

      <section className="sec" aria-labelledby="about-entries">
        <h2 id="about-entries" className="sec-title">
          Your Entries
        </h2>
        <div className="mt-4 flex flex-wrap gap-3">
          {store.hasSample() ? (
            <button
              type="button"
              className="btn btn-line"
              onClick={() => {
                store.clearSample();
                notify('Sample entries cleared.', () => store.loadSample());
              }}
            >
              Clear The Sample Entries
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-line"
              onClick={() => {
                store.loadSample();
                notify('Sample entries loaded.', () => store.clearSample());
              }}
            >
              Load Sample Entries
            </button>
          )}
          <button type="button" className="btn btn-line" onClick={() => void copyEverything()}>
            Copy Everything As Text
          </button>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          {erasing ? (
            <>
              <p className="font-semibold">Erase every entry on this device? This cannot be undone.</p>
              <div className="mt-3 flex gap-3">
                <button
                  type="button"
                  className="btn btn-danger flex-1"
                  onClick={() => {
                    store.reset();
                    setErasing(false);
                    notify('Everything on this device was erased.');
                  }}
                >
                  Yes, Erase It All
                </button>
                <button type="button" className="btn btn-line flex-1" onClick={() => setErasing(false)}>
                  Keep My Entries
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="btn btn-danger" onClick={() => setErasing(true)}>
              Erase Everything On This Device
            </button>
          )}
        </div>
      </section>

      <footer className="mt-10 border-t border-line pt-4">
        <p className="hint">
          {seed.appName} keeps a record of what happened. It does not give medical advice. In an emergency call 000.
        </p>
      </footer>

      {medDraft && <MedicineSheet draft={medDraft} onClose={() => setMedDraft(null)} />}
      {addingAppointment && <AppointmentSheet onClose={() => setAddingAppointment(false)} />}
    </>
  );
}

function MedicineSheet({ draft, onClose }: { draft: MedDraft; onClose: () => void }): ReactNode {
  const { store, notify } = useApp();
  const [med, setMed] = useState<MedDraft>(draft);
  const [error, setError] = useState<string | null>(null);

  const save = (e: FormEvent): void => {
    e.preventDefault();
    const name = med.name.trim();
    if (!name) {
      setError('Give the medicine a name.');
      return;
    }
    store.saveMedicine({ ...med, name, dose: med.dose.trim() });
    notify(`${name} saved.`);
    onClose();
  };

  return (
    <Sheet title={draft.id ? `Change ${draft.name}` : 'Add A Medicine'} onClose={onClose}>
      <form className="grid gap-5" onSubmit={save}>
        <div>
          <label className="label" htmlFor="med-name">
            Name
          </label>
          <input
            id="med-name"
            className="field"
            type="text"
            value={med.name}
            onChange={(e) => setMed({ ...med, name: e.target.value })}
            autoComplete="off"
          />
          {error && (
            <p className="mt-2 font-semibold text-crit" role="alert">
              {error}
            </p>
          )}
        </div>
        <Choice<MedRole>
          legend="How It Is Taken"
          options={[
            { value: 'regular', label: 'Regularly' },
            { value: 'breakthrough', label: 'When Needed' },
          ]}
          value={med.role}
          keepOne
          onChange={(v) => v && setMed({ ...med, role: v })}
        />
        <div>
          <label className="label" htmlFor="med-dose">
            Dose, As The Label Says
          </label>
          <input
            id="med-dose"
            className="field"
            type="text"
            value={med.dose}
            onChange={(e) => setMed({ ...med, dose: e.target.value })}
            placeholder="Copy it from the pharmacy label"
            autoComplete="off"
          />
        </div>
        <Choice<MedShape>
          legend="Mark"
          options={SHAPES.map((s) => ({
            value: s,
            label: SHAPE_LABEL[s],
            icon: <Tablet shape={s} className="h-5 w-5" />,
          }))}
          value={med.shape}
          keepOne
          onChange={(v) => v && setMed({ ...med, shape: v })}
        />
        <Choice<MedTone>
          legend="Colour"
          options={TONES.map((t) => ({
            value: t,
            label: TONE[t].label,
            icon: <span className={`inline-block h-4 w-4 rounded-full ${TONE[t].solid}`} />,
          }))}
          value={med.tone}
          keepOne
          onChange={(v) => v && setMed({ ...med, tone: v })}
        />
        <Choice<boolean>
          legend="Show On The Today Page"
          options={[
            { value: false, label: 'Yes' },
            { value: true, label: 'No, Not Taken Any More' },
          ]}
          value={med.archived}
          keepOne
          onChange={(v) => v !== undefined && setMed({ ...med, archived: v })}
        />
        <button type="submit" className="btn btn-solid w-full">
          Save This Medicine
        </button>
      </form>
    </Sheet>
  );
}

function AppointmentSheet({ onClose }: { onClose: () => void }): ReactNode {
  const { store, notify } = useApp();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = (e: FormEvent): void => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Say who the appointment is with.');
      return;
    }
    store.saveAppointment({ title: title.trim(), when: when.trim(), note: note.trim() });
    notify('Appointment saved.');
    onClose();
  };

  return (
    <Sheet title="Add An Appointment" onClose={onClose}>
      <form className="grid gap-5" onSubmit={save}>
        <div>
          <label className="label" htmlFor="appt-title">
            Who It Is With
          </label>
          <input id="appt-title" className="field" type="text" value={title} onChange={(e) => setTitle(e.target.value)} autoComplete="off" />
          {error && (
            <p className="mt-2 font-semibold text-crit" role="alert">
              {error}
            </p>
          )}
        </div>
        <div>
          <label className="label" htmlFor="appt-when">
            When
          </label>
          <input
            id="appt-when"
            className="field"
            type="text"
            value={when}
            onChange={(e) => setWhen(e.target.value)}
            placeholder="Such as Tuesday 9 February, 10.30 am"
            autoComplete="off"
          />
        </div>
        <div>
          <label className="label" htmlFor="appt-note">
            Anything To Remember
          </label>
          <input id="appt-note" className="field" type="text" value={note} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
        </div>
        <button type="submit" className="btn btn-solid w-full">
          Save This Appointment
        </button>
      </form>
    </Sheet>
  );
}
