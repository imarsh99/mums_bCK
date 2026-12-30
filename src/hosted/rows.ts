// How the app's shapes are written to, and read from, the database's rows.
// All of it is plain functions, so the wording of every column is tested without a database.
// What comes back from the database is checked before it is believed: a row that does not
// make sense is left out, never guessed at.

import type { Change } from '../lib/changes';
import type { Person } from '../lib/store';
import type {
  Appointment,
  Article,
  DailyCheck,
  LogEvent,
  MedRole,
  MedShape,
  MedTone,
  Medicine,
  Sleep,
  Source,
} from '../lib/types';
import type { Household } from './service';

type Row = Record<string, unknown>;

/** A change read from a row, with the time the record last changed it. */
export interface Read {
  change: Change;
  at: number;
}

const ROLES: readonly MedRole[] = ['regular', 'breakthrough'];
const SHAPES: readonly MedShape[] = ['round', 'oblong', 'capsule', 'diamond'];
const TONES: readonly MedTone[] = ['euc', 'plum', 'harbour'];
const SLEEPS: readonly Sleep[] = ['bad', 'ok', 'good'];

function isRow(v: unknown): v is Row {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

/** A database time as milliseconds, or null if it is not a time. */
function time(v: unknown): number | null {
  if (typeof v !== 'string') return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : null;
}

// ----- Medicines ---------------------------------------------------------------------

export function medicineToRow(m: Medicine): Row {
  return {
    id: m.id,
    name: m.name,
    role: m.role,
    shape: m.shape,
    tone: m.tone,
    dose: m.dose,
    archived: m.archived,
    sort_order: m.order,
  };
}

export function readMedicine(raw: unknown): Read | null {
  if (!isRow(raw)) return null;
  const id = text(raw.id);
  const name = text(raw.name);
  const role = oneOf(raw.role, ROLES);
  const shape = oneOf(raw.shape, SHAPES);
  const tone = oneOf(raw.tone, TONES);
  const at = time(raw.updated_at);
  if (!id || !name || !role || !shape || !tone || at === null) return null;
  const row: Medicine = {
    id,
    name,
    role,
    shape,
    tone,
    dose: text(raw.dose) ?? '',
    archived: raw.archived === true,
    order: typeof raw.sort_order === 'number' ? raw.sort_order : 0,
  };
  return { change: { table: 'medicines', id, row }, at };
}

// ----- The log -----------------------------------------------------------------------

export function eventToRow(e: LogEvent): Row {
  return {
    id: e.id,
    type: e.type,
    at: e.at,
    logged_by: e.by,
    medicine_id: e.type === 'dose' ? e.medId : null,
    score: e.type === 'pain' ? e.score : null,
    relief: e.type === 'relief' ? e.kind : null,
    note: e.type === 'note' ? e.text : null,
    // Saving an entry always brings it back, which is what an undo of a removal needs.
    removed_at: null,
  };
}

export function readEvent(raw: unknown): Read | null {
  if (!isRow(raw)) return null;
  const id = text(raw.id);
  const when = time(raw.at);
  const by = text(raw.logged_by);
  const at = time(raw.updated_at);
  if (!id || when === null || !by || at === null) return null;
  if (raw.removed_at !== null && raw.removed_at !== undefined) {
    return { change: { table: 'events', id, row: null }, at };
  }
  const base = { id, at: new Date(when).toISOString(), by };
  let row: LogEvent | null = null;
  if (raw.type === 'dose') {
    const medId = text(raw.medicine_id);
    if (medId) row = { ...base, type: 'dose', medId };
  } else if (raw.type === 'pain') {
    if (typeof raw.score === 'number' && raw.score >= 0 && raw.score <= 10) row = { ...base, type: 'pain', score: raw.score };
  } else if (raw.type === 'relief') {
    const kind = oneOf(raw.relief, ['working', 'wearing_off'] as const);
    if (kind) row = { ...base, type: 'relief', kind };
  } else if (raw.type === 'note') {
    const words = text(raw.note);
    if (words) row = { ...base, type: 'note', text: words };
  }
  return row ? { change: { table: 'events', id, row }, at } : null;
}

// ----- The end of day check ----------------------------------------------------------

export function checkToRow(day: string, c: DailyCheck | null): Row {
  return {
    day,
    walk_min: c?.walkMin ?? null,
    sleep: c?.sleep ?? null,
    bowels: c?.bowels ?? null,
    dizzy: c?.dizzy ?? null,
    fall: c?.fall ?? null,
  };
}

export function readCheck(raw: unknown): Read | null {
  if (!isRow(raw)) return null;
  const day = text(raw.day);
  const at = time(raw.updated_at);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || at === null) return null;
  const row: DailyCheck = {};
  if (typeof raw.walk_min === 'number') row.walkMin = raw.walk_min;
  const sleep = oneOf(raw.sleep, SLEEPS);
  if (sleep) row.sleep = sleep;
  if (typeof raw.bowels === 'boolean') row.bowels = raw.bowels;
  if (typeof raw.dizzy === 'boolean') row.dizzy = raw.dizzy;
  if (typeof raw.fall === 'boolean') row.fall = raw.fall;
  return { change: { table: 'checks', id: day, row: Object.keys(row).length > 0 ? row : null }, at };
}

// ----- Appointments ------------------------------------------------------------------

export function appointmentToRow(a: Appointment): Row {
  return { id: a.id, title: a.title, when_text: a.when, note: a.note, removed_at: null };
}

export function readAppointment(raw: unknown): Read | null {
  if (!isRow(raw)) return null;
  const id = text(raw.id);
  const title = text(raw.title);
  const at = time(raw.updated_at);
  if (!id || !title || at === null) return null;
  if (raw.removed_at !== null && raw.removed_at !== undefined) {
    return { change: { table: 'appointments', id, row: null }, at };
  }
  const row: Appointment = { id, title, when: text(raw.when_text) ?? '', note: text(raw.note) ?? '' };
  return { change: { table: 'appointments', id, row }, at };
}

// ----- The record's settings ---------------------------------------------------------

export function readHousehold(raw: unknown): Household | null {
  if (!isRow(raw)) return null;
  const appName = text(raw.app_name);
  const timeZone = text(raw.time_zone);
  if (!appName || !timeZone) return null;
  const people: Person[] = [];
  if (Array.isArray(raw.people)) {
    for (const p of raw.people) {
      if (!isRow(p)) continue;
      const id = text(p.id);
      const label = text(p.label);
      if (id && label) people.push({ id, label });
    }
  }
  return { appName, timeZone, people, helper: text(raw.helper) };
}

// ----- The library -------------------------------------------------------------------

export function readArticle(raw: unknown): Article | null {
  if (!isRow(raw)) return null;
  const slug = text(raw.slug);
  const title = text(raw.title);
  const group = text(raw.group_title);
  const updated = text(raw.updated);
  if (!slug || !title || !group || !updated) return null;
  const points = Array.isArray(raw.points) ? raw.points.filter((p): p is string => typeof p === 'string') : [];
  const sources: Source[] = [];
  if (Array.isArray(raw.sources)) {
    for (const s of raw.sources) {
      if (!isRow(s)) continue;
      const label = text(s.label);
      const url = text(s.url);
      if (label && url && /^https?:\/\//.test(url)) sources.push({ label, url });
    }
  }
  return {
    slug,
    title,
    group,
    order: typeof raw.sort_order === 'number' ? raw.sort_order : 0,
    pinned: raw.pinned === true,
    urgent: raw.urgent === true,
    updated,
    summary: text(raw.summary) ?? '',
    points,
    detail: text(raw.detail) ?? '',
    sources,
  };
}
