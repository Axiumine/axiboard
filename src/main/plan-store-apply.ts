// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes to a plan (plan-store.ts), made on the entries of one transaction: each kind of change, and what the
// archive and the marks are after them.

import * as serializer from '../../shared/src/plan-serializer';
import { isSession, phaseDone, settleMarks, stateBefore, type Before } from './plan-marks';
import { byPlace, treeOf } from './plan-store-view';
import type { PlanDb, PlanEntryKind, PlanEntryPatch, PlanEntryRow } from './plan-types';

/** The longest text of a phase, an item or a todo. */
export const MAX_ENTRY_TEXT = 2000;

/** A change to the phases, items and todos. `after` is a sibling's id, null for the first place, left out for the last. */
export type PlanOp =
  | { op: 'add_phase'; text: string; done?: boolean | null; after?: string | null; ref?: string }
  | { op: 'add_item'; phase: string; text: string; done?: boolean; after?: string | null; ref?: string }
  | { op: 'add_todo'; text: string; done?: boolean; after?: string | null; ref?: string }
  | { op: 'set_done'; id: string; done: boolean }
  | { op: 'set_text'; id: string; text: string }
  | { op: 'delete'; id: string }
  | { op: 'restore'; id: string }
  | { op: 'archive'; id: string }
  | { op: 'unarchive'; id: string }
  | { op: 'move'; id: string; after?: string | null; phase?: string };

/** A refusal: the message is for the person or the agent who asked. */
export class PlanError extends Error {}

function fail(message: string): never {
  throw new PlanError(message);
}

/**
 * The text of a phase, an item or a todo: one line, not blank, and not too
 * long when `limits` (what a person, an agent or a phone sends). Text read
 * from the old files keeps its length: it was there before any limit.
 */
function entryText(value: unknown, limits: boolean): string {
  if (typeof value !== 'string') fail('"text" must be text.');
  const text = serializer.oneLine(value);
  if (!text) fail('"text" must not be blank.');
  if (limits && text.length > MAX_ENTRY_TEXT) fail(`"text" must be at most ${MAX_ENTRY_TEXT} characters.`);
  return text;
}

/** The ordered list a live entry is in: the phases, the todos, or the items of one phase. */
const listKey = (row: Pick<PlanEntryRow, 'kind' | 'phaseId'>) => (row.kind === 'item' ? `item:${row.phaseId}` : row.kind);

// --- Applying the changes ---

/** What the changes of one transaction share. The entries are read once: each change keeps this copy and the database in step. */
interface Run {
  db: PlanDb;
  projectId: string;
  by: string | null;
  stamp: string;
  newId: () => string;
  /** Whether the text is limited: what a person, an agent or a phone sends, not what is read from the old files. */
  limits: boolean;
  all: Map<string, PlanEntryRow>;
  lists: Map<string, PlanEntryRow[]>;
  before: Before;
  refs: Record<string, string>;
  created: string[];
  previous: Record<string, string>;
  changed: boolean;
  /** The archive is settled once, at the end, from what the changes left: the phases the changes reach, each with whether it was done before them. */
  wasDone: Map<string, boolean>;
  /** The phases an open item came into, and the ones archived or taken back by hand. */
  opened: Set<string>;
  byHand: Set<string>;
  made: Set<string>;
}
interface NewEntry {
  text: unknown;
  done?: boolean | null;
  after?: string | null;
  ref?: unknown;
}
type OpOf<K extends PlanOp['op']> = Extract<PlanOp, { op: K }>;

export function startRun(start: Pick<Run, 'db' | 'projectId' | 'by' | 'stamp' | 'newId' | 'limits'>): Run {
  const tree = treeOf(start.db.listPlanEntries(start.projectId).map((row) => ({ ...row })));
  const lists = new Map<string, PlanEntryRow[]>([
    ['phase', tree.phases.map((phase) => phase.row)],
    ['todo', tree.todos],
  ]);
  for (const { row, items } of tree.phases) lists.set(`item:${row.id}`, items);
  return { ...start, all: tree.all, lists, before: stateBefore(tree.all), refs: {}, created: [], previous: {}, changed: false, wasDone: new Map(), opened: new Set(), byHand: new Set(), made: new Set() };
}

function listOf(run: Run, row: Pick<PlanEntryRow, 'kind' | 'phaseId'>): PlanEntryRow[] {
  const list = run.lists.get(listKey(row)) ?? [];
  run.lists.set(listKey(row), list);
  return list;
}

function update(run: Run, row: PlanEntryRow, patch: PlanEntryPatch) {
  run.db.updatePlanEntry(row.id, { ...patch, updatedAt: run.stamp, updatedBy: run.by });
  Object.assign(row, patch, { updatedAt: run.stamp, updatedBy: run.by });
}

/** The list in this order, each entry whose place moved written. */
function renumber(run: Run, key: string, list: PlanEntryRow[]) {
  run.lists.set(key, list);
  list.forEach((row, position) => {
    if (row.position !== position) update(run, row, { position });
  });
}

const refId = (run: Run, given: string) => run.refs[given] || given;
const isDone = (run: Run, phase: PlanEntryRow) => phaseDone(phase, run.lists.get(`item:${phase.id}`) || []);

/** The list with `row` after `after` (null or "": first; left out: last). */
function placed(run: Run, list: PlanEntryRow[], row: PlanEntryRow, after: string | null | undefined): PlanEntryRow[] {
  const rest = list.filter((other) => other.id !== row.id);
  if (after === undefined) return [...rest, row];
  if (after === null || after === '') return [row, ...rest];
  const at = rest.findIndex((other) => other.id === refId(run, after));
  if (at < 0) fail(`"after": ${after} is not in the same list.`);
  return [...rest.slice(0, at + 1), row, ...rest.slice(at + 1)];
}

function live(run: Run, given: unknown, label = '"id"'): PlanEntryRow {
  if (typeof given !== 'string' || !given) fail(`${label} must be the id of a phase, an item or a todo.`);
  const row = run.all.get(refId(run, given)) ?? fail(`${label}: there is no ${given} in this plan. read_plan gives the ids.`);
  if (row.deletedAt) fail(`${label}: ${given} is deleted.`);
  return row;
}

function livePhase(run: Run, given: string): PlanEntryRow {
  const phase = live(run, given, '"phase"');
  if (phase.kind !== 'phase') fail(`"phase": ${given} is not a phase.`);
  return phase;
}

/** Called before a phase, or an item of it, changes. */
function reach(run: Run, phaseId: string | null) {
  const phase = phaseId ? run.all.get(phaseId) : undefined;
  if (phase && !run.wasDone.has(phase.id)) run.wasDone.set(phase.id, !run.made.has(phase.id) && isDone(run, phase));
}

/**
 * An open item is in the phase now: there is work in it again, so its
 * own tick goes. Not in a phase made by the same changes: what is read
 * from the old files stays as it was there.
 */
function openItemIn(run: Run, phaseId: string | null) {
  const phase = phaseId ? run.all.get(phaseId) : undefined;
  if (!phase || phase.deletedAt) return;
  run.opened.add(phase.id);
  if (phase.done === 1 && !run.made.has(phase.id)) update(run, phase, { done: 0 });
}

function settlePhase(run: Run, phase: PlanEntryRow, was: boolean) {
  const is = isDone(run, phase);
  if (is && !was && !phase.archivedAt) update(run, phase, { archivedAt: run.stamp });
  else if (!is && phase.archivedAt && (was || run.opened.has(phase.id))) update(run, phase, { archivedAt: null });
}
/** What the changes left: the archive, then the date and the author of what they closed. */
export function settle(run: Run) {
  for (const [phaseId, was] of run.wasDone) {
    const phase = run.all.get(phaseId);
    if (phase && !phase.deletedAt && !run.byHand.has(phaseId)) settlePhase(run, phase, was);
  }
  settleMarks(run);
}

function link(run: Run, row: PlanEntryRow) {
  if (isSession(run.by)) run.db.insertPlanLink({ projectId: run.projectId, file: row.kind === 'todo' ? 'todos' : 'plan', itemText: row.text, sessionId: run.by, kind: 'ticked', at: run.stamp, entryId: row.id });
}

function newRow(run: Run, kind: PlanEntryKind, phaseId: string | null, fields: NewEntry): PlanEntryRow {
  return {
    id: run.newId(),
    projectId: run.projectId,
    kind,
    phaseId,
    position: 0,
    text: entryText(fields.text, run.limits),
    done: kind === 'phase' && (fields.done ?? null) === null ? null : Number(!!fields.done),
    createdAt: run.stamp,
    createdBy: run.by,
    updatedAt: run.stamp,
    updatedBy: run.by,
    deletedAt: null,
    archivedAt: kind === 'todo' && fields.done ? run.stamp : null,
    doneAt: null,
    doneBy: null,
  };
}

function add(run: Run, kind: PlanEntryKind, phaseId: string | null, fields: NewEntry) {
  const row = newRow(run, kind, phaseId, fields);
  if (kind === 'phase') run.made.add(row.id);
  if (kind === 'item') reach(run, phaseId);
  const list = placed(run, listOf(run, row), row, fields.after);
  row.position = list.indexOf(row);
  run.db.insertPlanEntry(row);
  run.all.set(row.id, row);
  renumber(run, listKey(row), list);
  if (typeof fields.ref === 'string' && fields.ref) run.refs[fields.ref] = row.id;
  run.created.push(row.id);
  if (kind === 'phase') reach(run, row.id);
  if (kind === 'item' && !row.done) openItemIn(run, phaseId);
  if (row.done) link(run, row);
  run.changed = true;
}

/** The entry a restore names: deleted or not, found by id or ref. */
function entryOf(run: Run, given: unknown): PlanEntryRow {
  if (typeof given !== 'string' || !given) fail('"id" must be the id of a deleted phase, item or todo.');
  return run.all.get(refId(run, given)) ?? fail(`"id": there is no ${given} in this plan.`);
}
/** The items that went with a phase come back with it, in their places. */
function restoreItems(run: Run, phase: PlanEntryRow, goneAt: string) {
  const own = [...run.all.values()].filter((item) => item.kind === 'item' && item.phaseId === phase.id);
  for (const item of own.filter((other) => other.deletedAt === goneAt)) update(run, item, { deletedAt: null });
  renumber(run, `item:${phase.id}`, own.filter((item) => !item.deletedAt).sort(byPlace));
}
function archiveEntry(run: Run, op: OpOf<'archive' | 'unarchive'>) {
  const row = live(run, op.id);
  if (row.kind !== 'phase') fail('Only a phase is archived by hand: an item goes with its phase, and a todo goes into the archive when it is ticked.');
  run.byHand.add(row.id);
  const archive = op.op === 'archive';
  if (!!row.archivedAt === archive) return;
  update(run, row, { archivedAt: archive ? run.stamp : null });
  run.changed = true;
}

// A method's type: each handler names the one kind of change it takes, and is found by that `op`, so it is given no other.
type Handler = { handle(run: Run, op: PlanOp): void }['handle'];
/** What each kind of change does, found by the `op` it names. */
const HANDLERS = new Map<unknown, Handler>(
  Object.entries<Handler>({
    add_phase: (run, op) => add(run, 'phase', null, op),
    add_item: (run, op) => add(run, 'item', livePhase(run, op.phase).id, op),
    add_todo: (run, op) => add(run, 'todo', null, op),
    set_done: (run, op) => {
      const row = live(run, op.id);
      const done: unknown = op.done;
      if (typeof done !== 'boolean') fail('"done" must be true or false.');
      const tick = Number(done);
      if (row.done === tick) return;
      if (row.kind !== 'todo') reach(run, row.kind === 'item' ? row.phaseId : row.id);
      update(run, row, row.kind === 'todo' ? { done: tick, archivedAt: done ? run.stamp : null } : { done: tick });
      if (row.kind === 'item' && !done) openItemIn(run, row.phaseId);
      if (done) link(run, row);
      run.changed = true;
    },
    set_text: (run, op) => {
      const row = live(run, op.id);
      const text = entryText(op.text, run.limits);
      if (row.text === text) return;
      if (!(row.id in run.previous)) run.previous[row.id] = row.text;
      update(run, row, { text });
      run.changed = true;
    },
    delete: (run, op) => {
      const row = live(run, op.id);
      if (row.kind === 'item') reach(run, row.phaseId);
      update(run, row, { deletedAt: run.stamp });
      // A phase goes with its items; restoring it brings back the ones that went with it.
      if (row.kind === 'phase') {
        for (const item of run.lists.get(`item:${row.id}`) || []) update(run, item, { deletedAt: run.stamp });
        run.lists.delete(`item:${row.id}`);
      }
      renumber(
        run,
        listKey(row),
        listOf(run, row).filter((other) => other.id !== row.id),
      );
      run.changed = true;
    },
    restore: (run, op) => {
      const row = entryOf(run, op.id);
      if (!row.deletedAt) return;
      if (row.kind === 'item' && !listOf(run, { kind: 'phase', phaseId: null }).some((phase) => phase.id === row.phaseId)) fail('Its phase is deleted: restore the phase first.');
      const goneAt = row.deletedAt;
      if (row.kind === 'item') reach(run, row.phaseId);
      update(run, row, { deletedAt: null });
      if (row.kind === 'phase') restoreItems(run, row, goneAt);
      // Back where it was, as far as the list still goes.
      const list = listOf(run, row).filter((other) => other.id !== row.id);
      list.splice(Math.min(row.position, list.length), 0, row);
      renumber(run, listKey(row), list);
      if (row.kind === 'item' && !row.done) openItemIn(run, row.phaseId);
      run.changed = true;
    },
    archive: archiveEntry,
    unarchive: archiveEntry,
    move: (run, op) => {
      const row = live(run, op.id);
      if (op.phase !== undefined) {
        if (row.kind !== 'item') fail('Only an item moves to another phase.');
        const phase = livePhase(run, op.phase);
        if (phase.id !== row.phaseId) {
          reach(run, row.phaseId);
          reach(run, phase.id);
          renumber(
            run,
            listKey(row),
            listOf(run, row).filter((other) => other.id !== row.id),
          );
          update(run, row, { phaseId: phase.id });
          if (!row.done) openItemIn(run, phase.id);
        }
      }
      renumber(run, listKey(row), placed(run, listOf(run, row), row, op.after));
      run.changed = true;
    },
  } satisfies { [K in PlanOp['op']]: (run: Run, op: OpOf<K>) => void }),
);

export function applyOp(run: Run, op: PlanOp) {
  const given: unknown = op;
  if (typeof given !== 'object' || given === null) fail('Each change must be an object.');
  const handler = HANDLERS.get(op.op);
  if (!handler) fail(`Unknown change: ${op.op}. One of add_phase, add_item, add_todo, set_done, set_text, delete, restore, archive, unarchive, move.`);
  handler(run, op);
}
