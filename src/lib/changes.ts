// One change to the family's record, in the app's own shapes. The store says what
// changed, the sync engine carries it, and a backend turns it into rows.

import type { Appointment, DailyCheck, LogEvent, Medicine } from './types';

/** A row of null means the thing was removed. A medicine is never removed, only archived. */
export type Change =
  | { table: 'medicines'; id: string; row: Medicine }
  | { table: 'appointments'; id: string; row: Appointment | null }
  | { table: 'checks'; id: string; row: DailyCheck | null }
  | { table: 'events'; id: string; row: LogEvent | null };

export type Table = Change['table'];

/** The order changes are sent in: a dose points to a medicine, so medicines go first. */
export const TABLE_ORDER: readonly Table[] = ['medicines', 'appointments', 'checks', 'events'];

export function keyOf(change: { table: Table; id: string }): string {
  return `${change.table}:${change.id}`;
}

/** True for the invented entries that show how the app looks. They never leave the device. */
export function isSample(change: Change): boolean {
  return change.row !== null && 'sample' in change.row && change.row.sample === true;
}
