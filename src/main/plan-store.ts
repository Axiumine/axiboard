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
import type { PlanDb, PlanEntryKind, PlanEntryPatch, PlanEntryRow } from './plan-types';

/** The longest text of a phase, an item or a todo. */
export const MAX_ENTRY_TEXT = 2000;
/** The most changes in one update_plan call or apply-plan-ops. */
export const MAX_OPS = 200;

export interface PlanItemView {
  id: string;
  line: number;
  text: string;
  done: boolean;
  /** A todo's: when it went into the archive. An item has none, it goes with its phase. */
  archivedAt?: string | null;
}
export interface PhaseView {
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

const fail = (message: string): never => { throw new PlanError(message); };

const byPlace = (a: PlanEntryRow, b: PlanEntryRow) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** The live entries of a project, in order: the phases with their items, and the todos. */
interface Tree {
  all: Map<string, PlanEntryRow>;
  phases: PlanEntryRow[];
  items: Map<string, PlanEntryRow[]>;
  todos: PlanEntryRow[];
}

function treeOf(rows: PlanEntryRow[]): Tree {
  const all = new Map(rows.map(row => [row.id, row]));
  const live = rows.filter(row => !row.deletedAt);
  const phases = live.filter(row => row.kind === 'phase').sort(byPlace);
  const phaseIds = new Set(phases.map(row => row.id));
  const items = new Map<string, PlanEntryRow[]>(phases.map(row => [row.id, []]));
  for (const row of live) {
    if (row.kind === 'item' && row.phaseId && phaseIds.has(row.phaseId)) items.get(row.phaseId)!.push(row);
  }
  for (const list of items.values()) list.sort(byPlace);
  const todos = live.filter(row => row.kind === 'todo').sort(byPlace);
  return { all, phases, items, todos };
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

/** A phase is done when it is ticked, or, without a tick of its own, when it has items and all are ticked. */
const phaseDone = (phase: Pick<PlanEntryRow, 'done'>, items: Pick<PlanEntryRow, 'done'>[]) =>
  phase.done === 1 || (phase.done === null && items.length > 0 && items.every(item => !!item.done));

/** Where each entry is in the Markdown: the line of its id. */
const linesOf = (ids: (string | null)[]) => new Map(ids.flatMap((id, line): [string, number][] => (id ? [[id, line]] : [])));

/** The ordered list a live entry is in: the phases, the todos, or the items of one phase. */
const listKey = (row: Pick<PlanEntryRow, 'kind' | 'phaseId'>) => (row.kind === 'item' ? `item:${row.phaseId}` : row.kind);

export function createPlanStore({ db, now = () => new Date().toISOString(), newId = () => crypto.randomUUID(), onChange = () => {} }: PlanStoreDeps) {
  /** The text 1.6 kept and its revision; an empty text at revision 0 when none was written. */
  function readText(projectId: string): { body: string; revision: number } {
    const doc = db.getPlanDoc(projectId);
    return { body: doc?.body ?? '', revision: doc?.revision ?? 0 };
  }

  function snapshot(projectId: string): PlanSnapshot {
    const tree = treeOf(db.listPlanEntries(projectId));
    const phases = tree.phases.map(phase => ({
      id: phase.id,
      text: phase.text,
      done: phase.done === null ? null : !!phase.done,
      isDone: phaseDone(phase, tree.items.get(phase.id) || []),
      archivedAt: phase.archivedAt,
      items: (tree.items.get(phase.id) || []).map(item => ({ id: item.id, text: item.text, done: !!item.done })),
    }));
    const todos = tree.todos.map(todo => ({ id: todo.id, text: todo.text, done: !!todo.done, archivedAt: todo.archivedAt }));
    const tracker = serializer.renderTracker(phases);
    const todoText = serializer.renderTodos(todos);
    const trackerLines = linesOf(tracker.ids);
    const todoLines = linesOf(todoText.ids);
    const phaseViews: PhaseView[] = phases.map(phase => {
      const items = phase.items.map(item => ({ id: item.id, line: trackerLines.get(item.id) ?? -1, text: item.text, done: item.done }));
      const ticked = items.filter(item => item.done).length;
      return { id: phase.id, title: phase.text, line: trackerLines.get(phase.id) ?? -1, headingDone: phase.done, items, ticked, done: phase.isDone, archivedAt: phase.archivedAt };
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
      todos: todos.map(todo => ({ id: todo.id, line: todoLines.get(todo.id) ?? -1, text: todo.text, done: todo.done, archivedAt: todo.archivedAt })),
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
    const ids = kind === 'todos' ? shot.todoIds : kind === 'plan' ? shot.trackerIds : [];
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
        const stamp = now();
        const refs: Record<string, string> = {};
        const created: string[] = [];
        const previous: Record<string, string> = {};
        let changed = false;
        // The entries, read once: each change keeps this copy and the database in step.
        const rows = db.listPlanEntries(projectId).map(row => ({ ...row }));
        const all = new Map(rows.map(row => [row.id, row]));
        const tree = treeOf(rows);
        const lists = new Map<string, PlanEntryRow[]>([['phase', tree.phases], ['todo', tree.todos]]);
        for (const [phaseId, items] of tree.items) lists.set(`item:${phaseId}`, items);
        const listOf = (row: Pick<PlanEntryRow, 'kind' | 'phaseId'>) => {
          const key = listKey(row);
          if (!lists.has(key)) lists.set(key, []);
          return lists.get(key)!;
        };
        const update = (row: PlanEntryRow, patch: PlanEntryPatch) => {
          db.updatePlanEntry(row.id, { ...patch, updatedAt: stamp, updatedBy: by });
          Object.assign(row, patch, { updatedAt: stamp, updatedBy: by });
        };
        /** The list in this order, each entry whose place moved written. */
        const renumber = (key: string, list: PlanEntryRow[]) => {
          lists.set(key, list);
          list.forEach((row, position) => { if (row.position !== position) update(row, { position }); });
        };
        const ids = (given: string) => refs[given] || given;
        // --- The archive: settled once, at the end, from what the changes left ---
        /** The phases the changes reach, each with whether it was done before them. */
        const wasDone = new Map<string, boolean>();
        /** The phases an open item came into, and the ones archived or taken back by hand. */
        const opened = new Set<string>();
        const byHand = new Set<string>();
        const made = new Set<string>();
        const isDone = (phase: PlanEntryRow) => phaseDone(phase, lists.get(`item:${phase.id}`) || []);
        /** Called before a phase, or an item of it, changes. */
        const reach = (phaseId: string | null) => {
          const phase = phaseId ? all.get(phaseId) : undefined;
          if (phase && !wasDone.has(phase.id)) wasDone.set(phase.id, !made.has(phase.id) && isDone(phase));
        };
        /**
         * An open item is in the phase now: there is work in it again, so its
         * own tick goes. Not in a phase made by the same changes: what is read
         * from the old files stays as it was there.
         */
        const openItemIn = (phaseId: string | null) => {
          const phase = phaseId ? all.get(phaseId) : undefined;
          if (!phase || phase.deletedAt) return;
          opened.add(phase.id);
          if (phase.done === 1 && !made.has(phase.id)) update(phase, { done: 0 });
        };
        const settleArchive = () => {
          for (const [phaseId, was] of wasDone) {
            const phase = all.get(phaseId)!;
            if (phase.deletedAt || byHand.has(phaseId)) continue;
            const is = isDone(phase);
            if (is && !was && !phase.archivedAt) update(phase, { archivedAt: stamp });
            else if (!is && phase.archivedAt && (was || opened.has(phaseId))) update(phase, { archivedAt: null });
          }
        };
        /** The list with `row` after `after` (null or "": first; left out: last). */
        const placed = (list: PlanEntryRow[], row: PlanEntryRow, after: string | null | undefined): PlanEntryRow[] => {
          const rest = list.filter(other => other.id !== row.id);
          if (after === undefined) return [...rest, row];
          if (after === null || after === '') return [row, ...rest];
          const at = rest.findIndex(other => other.id === ids(after));
          if (at < 0) fail(`"after": ${after} is not in the same list.`);
          return [...rest.slice(0, at + 1), row, ...rest.slice(at + 1)];
        };
        const live = (given: unknown, label = '"id"'): PlanEntryRow => {
          if (typeof given !== 'string' || !given) fail(`${label} must be the id of a phase, an item or a todo.`);
          const row = all.get(ids(given as string));
          if (!row) fail(`${label}: there is no ${given} in this plan. read_plan gives the ids.`);
          if (row!.deletedAt) fail(`${label}: ${given} is deleted.`);
          return row!;
        };
        const link = (row: PlanEntryRow) => {
          if (!by) return;
          db.insertPlanLink({ projectId, file: row.kind === 'todo' ? 'todos' : 'plan', itemText: row.text, sessionId: by, kind: 'ticked', at: stamp, entryId: row.id });
        };
        const add = (kind: PlanEntryKind, phaseId: string | null, text: unknown, done: boolean | null | undefined, after: string | null | undefined, ref: unknown) => {
          const row: PlanEntryRow = {
            id: newId(), projectId, kind, phaseId, position: 0, text: entryText(text, limits),
            done: kind === 'phase' && (done === null || done === undefined) ? null : done ? 1 : 0,
            createdAt: stamp, createdBy: by, updatedAt: stamp, updatedBy: by, deletedAt: null,
            archivedAt: kind === 'todo' && done ? stamp : null,
          };
          if (kind === 'phase') made.add(row.id);
          if (kind === 'item') reach(phaseId);
          const list = placed(listOf(row), row, after);
          row.position = list.indexOf(row);
          db.insertPlanEntry(row);
          all.set(row.id, row);
          renumber(listKey(row), list);
          if (typeof ref === 'string' && ref) refs[ref] = row.id;
          created.push(row.id);
          if (kind === 'phase') reach(row.id);
          if (kind === 'item' && !row.done) openItemIn(phaseId);
          if (row.done) link(row);
          changed = true;
        };
        for (const op of ops) {
          if (!op || typeof op !== 'object') fail('Each change must be an object.');
          switch (op.op) {
            case 'add_phase':
              add('phase', null, op.text, op.done, op.after, op.ref);
              break;
            case 'add_item': {
              const phase = live(op.phase, '"phase"');
              if (phase.kind !== 'phase') fail(`"phase": ${op.phase} is not a phase.`);
              add('item', phase.id, op.text, !!op.done, op.after, op.ref);
              break;
            }
            case 'add_todo':
              add('todo', null, op.text, !!op.done, op.after, op.ref);
              break;
            case 'set_done': {
              const row = live(op.id);
              if (typeof op.done !== 'boolean') fail('"done" must be true or false.');
              const done = op.done ? 1 : 0;
              if (row.done === done) break;
              reach(row.kind === 'item' ? row.phaseId : row.kind === 'phase' ? row.id : null);
              update(row, row.kind === 'todo' ? { done, archivedAt: done ? stamp : null } : { done });
              if (row.kind === 'item' && !done) openItemIn(row.phaseId);
              if (done) link(row);
              changed = true;
              break;
            }
            case 'set_text': {
              const row = live(op.id);
              const text = entryText(op.text, limits);
              if (row.text === text) break;
              if (!(row.id in previous)) previous[row.id] = row.text;
              update(row, { text });
              changed = true;
              break;
            }
            case 'delete': {
              const row = live(op.id);
              if (row.kind === 'item') reach(row.phaseId);
              update(row, { deletedAt: stamp });
              // A phase goes with its items; restoring it brings back the ones that went with it.
              if (row.kind === 'phase') {
                for (const item of lists.get(`item:${row.id}`) || []) update(item, { deletedAt: stamp });
                lists.delete(`item:${row.id}`);
              }
              renumber(listKey(row), listOf(row).filter(other => other.id !== row.id));
              changed = true;
              break;
            }
            case 'restore': {
              if (typeof op.id !== 'string' || !op.id) fail('"id" must be the id of a deleted phase, item or todo.');
              const row = all.get(ids(op.id));
              if (!row) fail(`"id": there is no ${op.id} in this plan.`);
              if (!row!.deletedAt) break;
              if (row!.kind === 'item' && !(lists.get('phase') || []).some(phase => phase.id === row!.phaseId)) fail('Its phase is deleted: restore the phase first.');
              const goneAt = row!.deletedAt;
              if (row!.kind === 'item') reach(row!.phaseId);
              update(row!, { deletedAt: null });
              if (row!.kind === 'phase') {
                const items = [...all.values()].filter(item => item.kind === 'item' && item.phaseId === row!.id && item.deletedAt === goneAt);
                for (const item of items) update(item, { deletedAt: null });
                const kept = [...all.values()].filter(item => item.kind === 'item' && item.phaseId === row!.id && !item.deletedAt).sort(byPlace);
                renumber(`item:${row!.id}`, kept);
              }
              // Back where it was, as far as the list still goes.
              const list = listOf(row!).filter(other => other.id !== row!.id);
              list.splice(Math.min(row!.position, list.length), 0, row!);
              renumber(listKey(row!), list);
              if (row!.kind === 'item' && !row!.done) openItemIn(row!.phaseId);
              changed = true;
              break;
            }
            case 'archive':
            case 'unarchive': {
              const row = live(op.id);
              if (row.kind !== 'phase') fail('Only a phase is archived by hand: an item goes with its phase, and a todo goes into the archive when it is ticked.');
              byHand.add(row.id);
              if (!!row.archivedAt === (op.op === 'archive')) break;
              update(row, { archivedAt: op.op === 'archive' ? stamp : null });
              changed = true;
              break;
            }
            case 'move': {
              const row = live(op.id);
              if (op.phase !== undefined) {
                if (row.kind !== 'item') fail('Only an item moves to another phase.');
                const phase = live(op.phase, '"phase"');
                if (phase.kind !== 'phase') fail(`"phase": ${op.phase} is not a phase.`);
                if (phase.id !== row.phaseId) {
                  reach(row.phaseId);
                  reach(phase.id);
                  renumber(listKey(row), listOf(row).filter(other => other.id !== row.id));
                  update(row, { phaseId: phase.id });
                  if (!row.done) openItemIn(phase.id);
                }
              }
              renumber(listKey(row), placed(listOf(row), row, op.after));
              changed = true;
              break;
            }
            default:
              fail(`Unknown change: ${String((op as { op?: unknown }).op)}. One of add_phase, add_item, add_todo, set_done, set_text, delete, restore, archive, unarchive, move.`);
          }
        }
        settleArchive();
        return { ok: true, changed, ids: refs, created, previous };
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
