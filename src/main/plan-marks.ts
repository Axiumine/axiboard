// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When each phase, item and todo of a plan was closed, and who closed it: `doneAt` and `doneBy` of plan_entries.
//
// Every change to a plan goes through one place of plan-store.ts, whoever makes it (the tabs, a phone, a session, the
// factory, a file read into the plan), and the dates are settled there, once, from what the changes left: what was open and
// is done now takes the time and the author, what is open loses both, and the rest keeps its own. So a new name, a move or a
// deletion that is undone never changes a date.
//
// What was done before the dates were kept has none, and gets none; nor does what is read from a file that no session
// wrote just now. `planDatesSince` of a project says from when they are all there.
import type Database from 'better-sqlite3';
import { isClientId } from '../../shared/src/client-id';
import { oneLine } from '../../shared/src/plan-serializer';
import type { PlanDb, PlanEntryRow } from './plan-types';

/** What a reader of the plan is told of a closed entry; nothing of one that has no date. */
export interface PlanMarks {
  doneAt?: string;
  /** The session that closed it, the id of an app outside Axiboard (shared/src/client-id.ts), or 'factory'; null for the user. */
  doneBy?: string | null;
}

const COLUMNS = { plan_entries: ['doneAt', 'doneBy'], projects: ['planDatesSince'] } as const;

const UNDATE = 'UPDATE plan_entries SET doneAt = NULL, doneBy = NULL WHERE';
/** There is an open item in the phase now, which has no tick of its own. */
const HAS_WORK = `ON plan_entries WHEN NEW.kind = 'item' AND NEW.done IS NOT 1 AND NEW.deletedAt IS NULL
    BEGIN ${UNDATE} id = NEW.phaseId AND done IS NULL; END`;

// An older version of the app that opens this database writes no dates: what it closes has none, and what it opens again
// must lose its own, or it would have an old one when it is closed the next time. A phase with no tick of its own opens with
// its items: when one of them is opened, and when an open one is added to it, moved into it or restored.
const TRIGGERS = {
  plan_entries_reopened: `AFTER UPDATE OF done ON plan_entries WHEN OLD.done = 1 AND NEW.done IS NOT 1
    BEGIN ${UNDATE} id = NEW.id OR (id = NEW.phaseId AND done IS NULL); END`,
  plan_entries_added: `AFTER INSERT ${HAS_WORK}`,
  plan_entries_placed: `AFTER UPDATE OF phaseId, deletedAt ${HAS_WORK}`,
} as const;

const UNDATED = "planStore = 'db' AND planDatesSince IS NULL";

/** The statements that add what the database lacks; none when it has it all. */
function lacking(db: Database.Database): string[] {
  const namesIn = (query: string): Set<string> =>
    new Set(
      db
        .prepare<[], { name: string }>(query)
        .all()
        .map(({ name }) => name),
    );
  const columns = Object.entries(COLUMNS).flatMap(([table, names]) => {
    const there = namesIn(`PRAGMA table_info(${table})`);
    return names.filter((name) => !there.has(name)).map((name) => `ALTER TABLE ${table} ADD COLUMN ${name} TEXT`);
  });
  const there = namesIn("SELECT name FROM sqlite_schema WHERE type = 'trigger'");
  return [...columns, ...Object.entries(TRIGGERS).flatMap(([name, rule]) => (there.has(name) ? [] : [`CREATE TRIGGER ${name} ${rule}`]))];
}

/**
 * The columns and the triggers, added once, and from when each plan in the database has its dates: set once, and never
 * changed. The main process and the indexing worker both come here as they start: where nothing is missing nothing is
 * written, and else the transaction waits for its turn to write, as one that began by reading would be refused at once.
 */
export function keepPlanMarks(db: Database.Database, now: string = new Date().toISOString()): void {
  const isWhole = !lacking(db).length && db.prepare(`SELECT 1 FROM projects WHERE ${UNDATED} LIMIT 1`).get() === undefined;
  if (isWhole) return;
  db.transaction(() => {
    // Looked at again: the other one may have added it meanwhile.
    for (const statement of lacking(db)) db.exec(statement);
    db.prepare<[string]>(`UPDATE projects SET planDatesSince = ? WHERE ${UNDATED}`).run(now);
  }).immediate();
}

/** Whether a change has a session to link to the entry (plan_links): not one of the user, nor of an app outside Axiboard. */
export const isSession = (by: string | null): by is string => !!by && !isClientId(by);

/** A session that started under a temporary id has its real one: what it closed meanwhile is still its own. How many entries that is. */
export function rekeyPlanMarks(db: Database.Database, fromId: string, toId: string): number {
  return db.prepare<[string, string]>('UPDATE plan_entries SET doneBy = ? WHERE doneBy = ?').run(toId, fromId).changes;
}

/** A phase is done when it is ticked, or, without a tick of its own, when it has items and all are ticked. */
export const phaseDone = (phase: Pick<PlanEntryRow, 'done'>, items: Pick<PlanEntryRow, 'done'>[]): boolean => phase.done === 1 || (phase.done === null && items.length > 0 && items.every((item) => !!item.done));

/** The items of each phase. Those of a deleted phase are the ones that went with it, and that come back with it. */
function itemsByPhase(all: ReadonlyMap<string, PlanEntryRow>): Map<string, PlanEntryRow[]> {
  const byPhase = new Map<string, PlanEntryRow[]>();
  for (const row of all.values()) {
    if (row.kind !== 'item' || !row.phaseId || row.deletedAt !== all.get(row.phaseId)?.deletedAt) continue;
    byPhase.set(row.phaseId, [...(byPhase.get(row.phaseId) ?? []), row]);
  }
  return byPhase;
}

const isDone = (row: PlanEntryRow, items: ReadonlyMap<string, PlanEntryRow[]>): boolean => (row.kind === 'phase' ? phaseDone(row, items.get(row.id) ?? []) : row.done === 1);

/** What was done, and what was deleted, before the changes. */
export interface Before {
  done: ReadonlySet<string>;
  deleted: ReadonlySet<string>;
}

export function stateBefore(all: ReadonlyMap<string, PlanEntryRow>): Before {
  const items = itemsByPhase(all);
  const idsOf = (test: (row: PlanEntryRow) => boolean): Set<string> => new Set([...all.values()].filter(test).map(({ id }) => id));
  return { done: idsOf((row) => isDone(row, items)), deleted: idsOf((row) => row.deletedAt !== null) };
}

/** What settleMarks reads of the changes of one transaction (plan-store.ts). */
interface MarkedRun {
  db: Pick<PlanDb, 'updatePlanEntry'>;
  stamp: string;
  /** Who makes the changes. */
  by: string | null;
  /** False for what is read from files. */
  limits: boolean;
  all: ReadonlyMap<string, PlanEntryRow>;
  before: Before;
  /** The phases the changes reached. */
  wasDone: ReadonlyMap<string, boolean>;
}

type Mark = Pick<PlanEntryRow, 'doneAt' | 'doneBy'>;
const NONE: Mark = { doneAt: null, doneBy: null };

const latest = (marks: readonly Mark[]): Mark => marks.reduce((last, { doneAt, doneBy }) => ((doneAt ?? '') > (last.doneAt ?? '') ? { doneAt, doneBy } : last), NONE);

/** The mark of what these changes closed. */
function newMark({ by, limits, stamp, before }: MarkedRun, items: readonly PlanEntryRow[]): Mark {
  // Read from a file, with no session that wrote it: it was done at some time before, and nobody knows when.
  if (!limits && by === null) return NONE;
  // A deleted item that came back closes its phase again: nothing was done now.
  if (items.some(({ id, deletedAt }) => before.deleted.has(id) && deletedAt === null)) return latest(items);
  return { doneAt: stamp, doneBy: by };
}

/** Writes the date and the author of what the changes closed, and takes them from what they opened again. */
export function settleMarks(run: MarkedRun): void {
  const { db, stamp, all, before, wasDone } = run;
  const itemsOf = itemsByPhase(all);
  // The items first: a phase may take the date of its last one.
  const rows = [...all.values()].sort((a, b) => Number(a.kind === 'phase') - Number(b.kind === 'phase'));
  for (const row of rows) {
    const { doneAt, doneBy } = row;
    let mark: Mark = NONE;
    if (isDone(row, itemsOf)) mark = before.done.has(row.id) ? { doneAt, doneBy } : newMark(run, itemsOf.get(row.id) ?? []);
    // Opened and closed again by the same changes: the trigger took the date from the row, and it is written back.
    const mayBeLost = mark.doneAt !== null && (row.updatedAt === stamp || wasDone.has(row.id));
    if (mark.doneAt === doneAt && mark.doneBy === doneBy && !mayBeLost) continue;
    db.updatePlanEntry(row.id, mark);
    Object.assign(row, mark);
  }
}

/** What a reader is told of an entry that is done or not. */
export function marksOf({ doneAt, doneBy }: PlanEntryRow, done: boolean): PlanMarks {
  return done && doneAt !== null ? { doneAt, doneBy } : {};
}

interface Named {
  id: string;
  title?: string;
  text?: string;
  done: boolean;
  items?: readonly Named[];
}
interface Shot {
  plan: { phases: readonly Named[] };
  todos: readonly Named[];
}

const ENTRIES = new Map<string, (shot: Shot) => readonly Named[]>([
  ['plan', ({ plan }) => plan.phases.flatMap((phase) => [phase, ...(phase.items ?? [])])],
  ['todos', ({ todos }) => todos],
]);

/** The id of the entry a session is started on, by the text it has now: the first one still open, or else the first. Null when there is none. */
export function entryNamed(shot: Shot, file: string, text: string): string | null {
  const wanted = oneLine(text);
  const named = (ENTRIES.get(file)?.(shot) ?? []).filter((entry) => (entry.title ?? entry.text) === wanted);
  return (named.find(({ done }) => !done) ?? named.at(0))?.id ?? null;
}
