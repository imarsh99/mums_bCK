// The shapes of everything the app keeps. No person's details live in the code:
// names, medicines and appointments arrive in the seed file at start up.

export type MedRole = 'regular' | 'breakthrough';
export type MedShape = 'round' | 'oblong' | 'capsule' | 'diamond';
export type MedTone = 'euc' | 'plum' | 'harbour';

export interface Medicine {
  id: string;
  name: string;
  /** regular: taken on a routine. breakthrough: taken when it is needed. */
  role: MedRole;
  shape: MedShape;
  tone: MedTone;
  /** The dose as the pharmacy label words it. Typed by the family, never suggested by the app. */
  dose: string;
  archived: boolean;
  order: number;
}

interface EventBase {
  id: string;
  /** When it happened, as an ISO time in UTC. */
  at: string;
  /** Who logged it. */
  by: string;
  /** True for the invented entries that show how the app looks. */
  sample?: boolean;
}

export interface DoseEvent extends EventBase {
  type: 'dose';
  medId: string;
}

export interface PainEvent extends EventBase {
  type: 'pain';
  score: number;
}

export interface ReliefEvent extends EventBase {
  type: 'relief';
  kind: 'working' | 'wearing_off';
}

export interface NoteEvent extends EventBase {
  type: 'note';
  text: string;
}

export type LogEvent = DoseEvent | PainEvent | ReliefEvent | NoteEvent;

export type Sleep = 'bad' | 'ok' | 'good';

export interface DailyCheck {
  walkMin?: number;
  sleep?: Sleep;
  bowels?: boolean;
  dizzy?: boolean;
  fall?: boolean;
  sample?: boolean;
}

export interface Appointment {
  id: string;
  title: string;
  when: string;
  note: string;
}

export interface Settings {
  person: string;
  textSize: 'standard' | 'larger';
  /** An IANA zone name, or 'device' for the zone of whatever is showing the page. */
  timeZone: string;
}

export interface AppData {
  version: 1;
  medicines: Medicine[];
  events: LogEvent[];
  /** Keyed by day, as YYYY-MM-DD in the home time zone. */
  checks: Record<string, DailyCheck>;
  appointments: Appointment[];
  settings: Settings;
  /**
   * Only in the hosted app, and only once this copy has been read from the family's
   * record: how far it has been brought up to date, as a time on the record's own clock.
   * It is kept with the copy, so a copy that is lost is read again from the beginning.
   */
  sync?: { cursor: number | null };
}

export interface Source {
  label: string;
  url: string;
}

export interface Article {
  slug: string;
  title: string;
  group: string;
  order: number;
  pinned: boolean;
  /** True for a page about getting help straight away, which is set apart in red. */
  urgent: boolean;
  updated: string;
  summary: string;
  points: string[];
  detail: string;
  sources: Source[];
}

export interface Library {
  groups: string[];
  articles: Article[];
}
