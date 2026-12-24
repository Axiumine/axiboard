// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's plan in the database: its phases with their items (what
// plan-tracker.md held) and its todos (todos.md). The plan has no free text:
// what plan.md held went into the project's note (plan-migration.ts).
//
// Every change is one transaction of db.ts, made in the main process, the only
// writer: two sessions that change the plan at once both keep their change,
// which files could not promise. The Plan tab, a phone and the sessions' tools
// (read_plan, update_plan) all come here.
//
// What the page and a phone read keeps the shape it had when the plan was in
// files (ProjectPlan of shared/src/remote/dto.ts): the line of an entry is its
// line in the Markdown plan-serializer writes for the plan, so a phone that
// names an item by its line still finds it, with the text it saw there.
//
// What is done goes into the archive: a phase that becomes done (with its
// items) and a ticked todo get an `archivedAt`, and lose it when they are open
// again. The archive is the same rows, so ids, links and the lines above hold;
// the snapshot has it all, and who reads the plan (the window, read_plan)
// leaves the archive out unless it was asked for.

import crypto from 'crypto';
import * as serializer from '../../shared/src/plan-serializer';
import { isSession, marksOf, phaseDone, settleMarks, stateBefore, type Before, type PlanMarks } from './plan-marks';
import type { PlanDb, PlanEntryKind, PlanEntryPatch, PlanEntryRow } from './plan-types';

/** The longest text of a phase, an item or a todo. */
export const MAX_ENTRY_TEXT = 2000;
/** The most changes in one update_plan call or apply-plan-ops. */
export const MAX_OPS = 200;

export interface PlanItemView extends PlanMarks {
  id: string;
  line: number;
  text: string;
  done: boolean;
  /** A todo's: when it was added, and when it went into the archive. An item has no archive of its own, it goes with its phase. */
  createdAt?: string;
  archivedAt?: string | null;
}
export interface PhaseView extends PlanMarks {
  id: string;
  title: string;
  line: number;
  headingDone: boolean | null;
  items: PlanItemView[];
  ticked: number;
  done: boolean;
  /** When it went into the archive, null while it is active. */
  archivedAt: string | null;
}
/** How much is in the archive: what a reader that leaves it out still counts. */
export interface PlanArchiveCounts { phases: number; phasesDone: number; todos: number; todosDone: number }
export interface PlanView { phases: PhaseView[]; done: number; total: number; next: PhaseView | null }

/** The plan as the page and a phone read it, besides the paths and the flags projects.ts adds. */
export interface PlanSnapshot {
  plan: PlanView;
  todos: PlanItemView[];
  archive: PlanArchiveCounts;
  /** ids[line] of the tracker's and the todos' Markdown: the entry on that line. */
  trackerIds: (string | null)[];
  todoIds: (string | null)[];
}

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

export type OpsResult =
  | { ok: true; changed: boolean; ids: Record<string, string>; created: string[]; previous: Record<string, string> }
  | { ok: false; error: string };

export interface PlanStoreDeps {
  db: PlanDb;
  now?: () => string;
  newId?: () => string;
  /** Told after a change was made, outside its transaction. */
  onChange?: (projectId: string) => void;
}

/** A refusal: the message is for the person or the agent who asked. */
export class PlanError extends Error {}

function fail(message: string): never {
  throw new PlanError(message);
}

const byPlace = (a: PlanEntryRow, b: PlanEntryRow) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** The live entries of a project, in order: the phases with their items, and the todos. */
interface Tree {
  all: Map<string, PlanEntryRow>;
  phases: { row: PlanEntryRow; items: PlanEntryRow[] }[];
  todos: PlanEntryRow[];
}

function treeOf(rows: PlanEntryRow[]): Tree {
  const all = new Map(rows.map(row => [row.id, row]));
  const live = rows.filter(row => !row.deletedAt);
  const phases = live.filter(row => row.kind === 'phase').sort(byPlace).map(row => ({ row, items: Array.of<PlanEntryRow>() }));
  const items = new Map(phases.map(phase => [phase.row.id, phase.items]));
  for (const row of live) {
    if (row.kind === 'item' && row.phaseId) items.get(row.phaseId)?.push(row);
  }
  for (const list of items.values()) list.sort(byPlace);
  const todos = live.filter(row => row.kind === 'todo').sort(byPlace);
  return { all, phases, todos };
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

/** Line ends as \n: a text written on Windows still matches a piece an agent gives with \n. */
export function toLf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Where each entry is in the Markdown: the line of its id. */
const linesOf = (ids: (string | null)[]) => new Map(ids.flatMap((id, line): [string, number][] => (id ? [[id, line]] : [])));

/** The ordered list a live entry is in: the phases, the todos, or the items of one phase. */
const listKey = (row: Pick<PlanEntryRow, 'kind' | 'phaseId'>) => (row.kind === 'item' ? `item:${row.phaseId}` : row.kind);

// --- Applying the changes ---

/** What the changes of one transaction share. The entries are read once: each change keeps this copy and the database in step. */
interface Run {
  db: PlanDb; projectId: string; by: string | null; stamp: string; newId: () => string;
  /** Whether the text is limited: what a person, an agent or a phone sends, not what is read from the old files. */
  limits: boolean;
  all: Map<string, PlanEntryRow>; lists: Map<string, PlanEntryRow[]>; before: Before;
  refs: Record<string, string>; created: string[]; previous: Record<string, string>; changed: boolean;
  /** The archive is settled once, at the end, from what the changes left: the phases the changes reach, each with whether it was done before them. */
  wasDone: Map<string, boolean>;
  /** The phases an open item came into, and the ones archived or taken back by hand. */
  opened: Set<string>; byHand: Set<string>; made: Set<string>;
}
interface NewEntry { text: unknown; done?: boolean | null; after?: string | null; ref?: unknown }
type OpOf<K extends PlanOp['op']> = Extract<PlanOp, { op: K }>;

function startRun(start: Pick<Run, 'db' | 'projectId' | 'by' | 'stamp' | 'newId' | 'limits'>): Run {
  const tree = treeOf(start.db.listPlanEntries(start.projectId).map(row => ({ ...row })));
  const lists = new Map<string, PlanEntryRow[]>([['phase', tree.phases.map(phase => phase.row)], ['todo', tree.todos]]);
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
  list.forEach((row, position) => { if (row.position !== position) update(run, row, { position }); });
}

const refId = (run: Run, given: string) => run.refs[given] || given;
const isDone = (run: Run, phase: PlanEntryRow) => phaseDone(phase, run.lists.get(`item:${phase.id}`) || []);

/** The list with `row` after `after` (null or "": first; left out: last). */
function placed(run: Run, list: PlanEntryRow[], row: PlanEntryRow, after: string | null | undefined): PlanEntryRow[] {
  const rest = list.filter(other => other.id !== row.id);
  if (after === undefined) return [...rest, row];
  if (after === null || after === '') return [row, ...rest];
  const at = rest.findIndex(other => other.id === refId(run, after));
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
function settle(run: Run) {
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
    id: run.newId(), projectId: run.projectId, kind, phaseId, position: 0, text: entryText(fields.text, run.limits),
    done: kind === 'phase' && (fields.done ?? null) === null ? null : Number(!!fields.done),
    createdAt: run.stamp, createdBy: run.by, updatedAt: run.stamp, updatedBy: run.by, deletedAt: null,
    archivedAt: kind === 'todo' && fields.done ? run.stamp : null, doneAt: null, doneBy: null,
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
  const own = [...run.all.values()].filter(item => item.kind === 'item' && item.phaseId === phase.id);
  for (const item of own.filter(other => other.deletedAt === goneAt)) update(run, item, { deletedAt: null });
  renumber(run, `item:${phase.id}`, own.filter(item => !item.deletedAt).sort(byPlace));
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
const HANDLERS = new Map<unknown, Handler>(Object.entries<Handler>({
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
    renumber(run, listKey(row), listOf(run, row).filter(other => other.id !== row.id));
    run.changed = true;
  },
  restore: (run, op) => {
    const row = entryOf(run, op.id);
    if (!row.deletedAt) return;
    if (row.kind === 'item' && !listOf(run, { kind: 'phase', phaseId: null }).some(phase => phase.id === row.phaseId)) fail('Its phase is deleted: restore the phase first.');
    const goneAt = row.deletedAt;
    if (row.kind === 'item') reach(run, row.phaseId);
    update(run, row, { deletedAt: null });
    if (row.kind === 'phase') restoreItems(run, row, goneAt);
    // Back where it was, as far as the list still goes.
    const list = listOf(run, row).filter(other => other.id !== row.id);
    list.splice(Math.min(row.position, list.length), 0, row);
    renumber(run, listKey(row), list);
    if (row.kind === 'item' && !row.done) openItemIn(run, row.phaseId);
    run.changed = true;
  },
  archive: archiveEntry, unarchive: archiveEntry,
  move: (run, op) => {
    const row = live(run, op.id);
    if (op.phase !== undefined) {
      if (row.kind !== 'item') fail('Only an item moves to another phase.');
      const phase = livePhase(run, op.phase);
      if (phase.id !== row.phaseId) {
        reach(run, row.phaseId);
        reach(run, phase.id);
        renumber(run, listKey(row), listOf(run, row).filter(other => other.id !== row.id));
        update(run, row, { phaseId: phase.id });
        if (!row.done) openItemIn(run, phase.id);
      }
    }
    renumber(run, listKey(row), placed(run, listOf(run, row), row, op.after));
    run.changed = true;
  },
} satisfies { [K in PlanOp['op']]: (run: Run, op: OpOf<K>) => void }));

function applyOp(run: Run, op: PlanOp) {
  const given: unknown = op;
  if (typeof given !== 'object' || given === null) fail('Each change must be an object.');
  const handler = HANDLERS.get(op.op);
  if (!handler) fail(`Unknown change: ${op.op}. One of add_phase, add_item, add_todo, set_done, set_text, delete, restore, archive, unarchive, move.`);
  handler(run, op);
}

export function createPlanStore({ db, now = () => new Date().toISOString(), newId = () => crypto.randomUUID(), onChange = () => {} }: PlanStoreDeps) {
  /** The text 1.6 kept and its revision; an empty text at revision 0 when none was written. */
  function readText(projectId: string): { body: string; revision: number } {
    const doc = db.getPlanDoc(projectId);
    return { body: doc?.body ?? '', revision: doc?.revision ?? 0 };
  }

  function snapshot(projectId: string): PlanSnapshot {
    const tree = treeOf(db.listPlanEntries(projectId));
    const phases = tree.phases.map(({ row: phase, items }) => ({
      id: phase.id,
      text: phase.text,
      done: phase.done === null ? null : !!phase.done,
      isDone: phaseDone(phase, items),
      kept: { archivedAt: phase.archivedAt, ...marksOf(phase, phaseDone(phase, items)) },
      items: items.map(item => ({ id: item.id, text: item.text, done: !!item.done, ...marksOf(item, !!item.done) })),
    }));
    const todos = tree.todos.map(todo => ({ id: todo.id, text: todo.text, done: !!todo.done, createdAt: todo.createdAt, archivedAt: todo.archivedAt, ...marksOf(todo, !!todo.done) }));
    const tracker = serializer.renderTracker(phases);
    const todoText = serializer.renderTodos(todos);
    const trackerLines = linesOf(tracker.ids);
    const todoLines = linesOf(todoText.ids);
    const phaseViews: PhaseView[] = phases.map(phase => {
      const items = phase.items.map(item => ({ ...item, line: Number(trackerLines.get(item.id)) }));
      const ticked = items.filter(item => item.done).length;
      return { id: phase.id, title: phase.text, line: Number(trackerLines.get(phase.id)), headingDone: phase.done, items, ticked, done: phase.isDone, ...phase.kept };
    });
    const archivedPhases = phaseViews.filter(phase => phase.archivedAt);
    const archivedTodos = todos.filter(todo => todo.archivedAt);
    return {
      plan: {
        phases: phaseViews,
        done: phaseViews.filter(phase => phase.done).length,
        total: phaseViews.length,
        next: phaseViews.find(phase => !phase.done && !phase.archivedAt) || null,
      },
      todos: todos.map(todo => ({ ...todo, line: Number(todoLines.get(todo.id)) })),
      archive: {
        phases: archivedPhases.length,
        phasesDone: archivedPhases.filter(phase => phase.done).length,
        todos: archivedTodos.length,
        todosDone: archivedTodos.filter(todo => todo.done).length,
      },
      trackerIds: tracker.ids,
      todoIds: todoText.ids,
    };
  }

  /** The id of the entry on a line of the tracker ('plan') or the todos ('todos'), as snapshot numbers them. */
  function entryAtLine(projectId: string, kind: string, line: number): string | null {
    const shot = snapshot(projectId);
    const ids = kind === 'todos' ? shot.todoIds : (kind === 'plan' && shot.trackerIds) || [];
    return Number.isInteger(line) ? ids[line] ?? null : null;
  }

  /** The Markdown of the tracker and the todos, as the files were before the plan moved into the database. */
  function markdown(projectId: string, projectName: string): Record<'plan-tracker.md' | 'todos.md', string> {
    const shot = snapshot(projectId);
    const phases = shot.plan.phases.map(phase => ({ text: phase.title, done: phase.headingDone, items: phase.items }));
    return {
      'plan-tracker.md': serializer.renderTracker(phases, `${projectName} plan tracker`).text,
      'todos.md': serializer.renderTodos(shot.todos, `${projectName} todos`).text,
    };
  }

  // --- The text of 1.6 ---
  // 1.6 kept a free text besides the phases (what plan.md held). The plan is
  // now its phases, items and todos only: plan-migration.ts moves a text that
  // is left into the project's note, then empties it here. Nothing else
  // writes it.

  /** Emptied, as a new version: the text it had stays among the last versions (plan_doc_revisions). */
  function clearText(projectId: string, by: string | null = null): number {
    return db.planTransaction(() => {
      const revision = readText(projectId).revision + 1;
      db.savePlanDoc({ projectId, body: '', revision, updatedAt: now(), updatedBy: by });
      return revision;
    });
  }

  // --- Phases, items and todos ---

  /** Changes made in one transaction: all of them, or none. What a person, an agent or a phone sends. */
  function applyOps(projectId: string, ops: PlanOp[], by: string | null = null): OpsResult {
    if (!Array.isArray(ops) || !ops.length) return { ok: false, error: 'There is nothing to change.' };
    if (ops.length > MAX_OPS) return { ok: false, error: `At most ${MAX_OPS} changes at a time.` };
    return runOps(projectId, ops, by, true);
  }

  /**
   * The same, for what plan-migration.ts reads from the old files: any number
   * of changes and any length of text, still in one transaction (with the
   * caller's, when it has one) and with one set of refs.
   */
  function importOps(projectId: string, ops: PlanOp[], by: string | null = null): OpsResult {
    if (!Array.isArray(ops) || !ops.length) return { ok: true, changed: false, ids: {}, created: [], previous: {} };
    return runOps(projectId, ops, by, false);
  }

  function runOps(projectId: string, ops: PlanOp[], by: string | null, limits: boolean): OpsResult {
    let result: OpsResult;
    try {
      result = db.planTransaction((): OpsResult => {
        const run = startRun({ db, projectId, by, limits, stamp: now(), newId });
        for (const op of ops) applyOp(run, op);
        settle(run);
        return { ok: true, changed: run.changed, ids: run.refs, created: run.created, previous: run.previous };
      });
    } catch (err) {
      if (err instanceof PlanError) return { ok: false, error: err.message };
      throw err;
    }
    if (result.ok && result.changed) onChange(projectId);
    return result;
  }

  /** The last versions of the text, newest first. */
  function revisions(projectId: string, limit = 50) {
    return db.listPlanDocRevisions(projectId, limit);
  }

  return { readText, clearText, snapshot, entryAtLine, markdown, applyOps, importOps, revisions };
}

export type PlanStore = ReturnType<typeof createPlanStore>;
