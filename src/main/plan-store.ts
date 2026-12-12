// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's plan in the database: its text (what plan.md held), its phases
// with their items (plan-tracker.md) and its todos (todos.md).
//
// Every change is one transaction of db.ts, made in the main process, the only
// writer: two sessions that change the plan at once both keep their change,
// which files could not promise. The Plan tab, a phone and the sessions' tools
// (read_plan, edit_plan, update_plan) all come here.
//
// The text changes either by replacing one exact piece of it (like an editor's
// find and replace: the piece must be there once), by adding to its end, or
// whole, from the revision the writer read: a text that changed meanwhile is
// not overwritten, the answer gives the current one instead.
//
// What the page and a phone read keeps the shape it had when the plan was in
// files (ProjectPlan of shared/src/remote/dto.ts): the line of an entry is its
// line in the Markdown plan-serializer writes for the plan, so a phone that
// names an item by its line still finds it, with the text it saw there.

import crypto from 'crypto';
import * as serializer from '../../shared/src/plan-serializer';
import type { PlanDb, PlanEntryKind, PlanEntryRow } from './plan-types';

/** The longest text of a phase, an item or a todo, and of the plan's text. */
export const MAX_ENTRY_TEXT = 2000;
export const MAX_PLAN_TEXT = 2_000_000;
/** The most changes in one update_plan call or apply-plan-ops. */
export const MAX_OPS = 200;

export interface PlanItemView { id: string; line: number; text: string; done: boolean }
export interface PhaseView {
  id: string;
  title: string;
  line: number;
  headingDone: boolean | null;
  items: PlanItemView[];
  ticked: number;
  done: boolean;
}
export interface PlanView { phases: PhaseView[]; done: number; total: number; next: PhaseView | null }

/** The plan as the page and a phone read it, besides the paths and the flags projects.ts adds. */
export interface PlanSnapshot {
  plan: PlanView;
  todos: PlanItemView[];
  body: string;
  revision: number;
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
  | { op: 'move'; id: string; after?: string | null; phase?: string };

export type OpsResult =
  | { ok: true; changed: boolean; ids: Record<string, string>; created: string[]; previous: Record<string, string> }
  | { ok: false; error: string };

/** A change to the plan's text: whole from a revision, one exact piece replaced, or text added at the end. */
export type TextEdit =
  | { body: string; baseRevision: number }
  | { oldText: string; newText: string }
  | { append: string };

export type TextResult =
  | { ok: true; revision: number; changed: boolean }
  | { ok: false; conflict: true; revision: number; body: string }
  | { ok: false; conflict?: false; error: string };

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

/** Has the text anything besides headings and comments? (plan.md's test for "a plan is written"). */
export function hasBody(content: unknown): boolean {
  return String(content || '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)
    .some(line => line.trim() && !/^#\s/.test(line.trim()));
}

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

/** The text of a phase, an item or a todo: one line, not blank, not too long. */
function entryText(value: unknown): string {
  if (typeof value !== 'string') fail('"text" must be text.');
  const text = serializer.oneLine(value);
  if (!text) fail('"text" must not be blank.');
  if (text.length > MAX_ENTRY_TEXT) fail(`"text" must be at most ${MAX_ENTRY_TEXT} characters.`);
  return text;
}

export function createPlanStore({ db, now = () => new Date().toISOString(), newId = () => crypto.randomUUID(), onChange = () => {} }: PlanStoreDeps) {
  /** The plan's text and its revision; an empty text at revision 0 when none was written. */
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
      items: (tree.items.get(phase.id) || []).map(item => ({ id: item.id, text: item.text, done: !!item.done })),
    }));
    const todos = tree.todos.map(todo => ({ id: todo.id, text: todo.text, done: !!todo.done }));
    const tracker = serializer.renderTracker(phases);
    const todoText = serializer.renderTodos(todos);
    const lineOf = (ids: (string | null)[], id: string) => ids.indexOf(id);
    const phaseViews: PhaseView[] = phases.map(phase => {
      const items = phase.items.map(item => ({ id: item.id, line: lineOf(tracker.ids, item.id), text: item.text, done: item.done }));
      const ticked = items.filter(item => item.done).length;
      const done = phase.done === true || (phase.done === null && items.length > 0 && ticked === items.length);
      return { id: phase.id, title: phase.text, line: lineOf(tracker.ids, phase.id), headingDone: phase.done, items, ticked, done };
    });
    const { body, revision } = readText(projectId);
    return {
      plan: {
        phases: phaseViews,
        done: phaseViews.filter(phase => phase.done).length,
        total: phaseViews.length,
        next: phaseViews.find(phase => !phase.done) || null,
      },
      todos: todos.map(todo => ({ id: todo.id, line: lineOf(todoText.ids, todo.id), text: todo.text, done: todo.done })),
      body,
      revision,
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

  /** The Markdown of the three files, as they were before the plan moved into the database. */
  function markdown(projectId: string, projectName: string): Record<'plan.md' | 'plan-tracker.md' | 'todos.md', string> {
    const shot = snapshot(projectId);
    const phases = shot.plan.phases.map(phase => ({ text: phase.title, done: phase.headingDone, items: phase.items }));
    return {
      'plan.md': shot.body,
      'plan-tracker.md': serializer.renderTracker(phases, `${projectName} plan tracker`).text,
      'todos.md': serializer.renderTodos(shot.todos, `${projectName} todos`).text,
    };
  }

  // --- The text ---

  function writeText(projectId: string, body: string, by: string | null): number {
    const revision = readText(projectId).revision + 1;
    db.savePlanDoc({ projectId, body, revision, updatedAt: now(), updatedBy: by });
    return revision;
  }

  /** One change to the text, from a person (by = null) or a session (its id). */
  function editText(projectId: string, edit: TextEdit, by: string | null = null): TextResult {
    let result: TextResult;
    try {
      result = db.planTransaction((): TextResult => {
        const current = readText(projectId);
        let next: string;
        if ('baseRevision' in edit) {
          if (typeof edit.body !== 'string') fail('The text must be text.');
          if (!Number.isInteger(edit.baseRevision)) fail('"base_revision" must be a whole number.');
          if (edit.baseRevision !== current.revision) return { ok: false, conflict: true, revision: current.revision, body: current.body };
          next = edit.body;
        } else if ('oldText' in edit) {
          if (typeof edit.oldText !== 'string' || !edit.oldText) fail('"old_text" must not be empty.');
          if (typeof edit.newText !== 'string') fail('"new_text" must be text.');
          const count = current.body.split(edit.oldText).length - 1;
          if (count === 0) fail('"old_text" is not in the plan. Read it again with read_plan.');
          if (count > 1) fail(`"old_text" is in the plan ${count} times. Give more of the text around it, so it is there once.`);
          next = current.body.replace(edit.oldText, () => edit.newText);
        } else {
          if (typeof edit.append !== 'string' || !edit.append.trim()) fail('The text to add must not be blank.');
          const base = current.body.replace(/\s+$/, '');
          next = `${base ? `${base}\n\n` : ''}${edit.append.replace(/^\s*\n/, '').replace(/\s+$/, '')}\n`;
        }
        if (next.length > MAX_PLAN_TEXT) fail(`The plan's text must be at most ${MAX_PLAN_TEXT} characters.`);
        if (next === current.body) return { ok: true, revision: current.revision, changed: false };
        return { ok: true, revision: writeText(projectId, next, by), changed: true };
      });
    } catch (err) {
      if (err instanceof PlanError) return { ok: false, error: err.message };
      throw err;
    }
    if (result.ok && result.changed) onChange(projectId);
    return result;
  }

  // --- Phases, items and todos ---

  /** Puts the list in this order: each one whose place moved is written. */
  function renumber(list: PlanEntryRow[], stamp: string, by: string | null) {
    list.forEach((row, position) => {
      if (row.position === position) return;
      db.updatePlanEntry(row.id, { position, updatedAt: stamp, updatedBy: by });
      row.position = position;
    });
  }

  /** The list with `row` placed after `after` (null: first; undefined: last). */
  function placed(list: PlanEntryRow[], row: PlanEntryRow, after: string | null | undefined, ids: (id: string) => string): PlanEntryRow[] {
    const rest = list.filter(other => other.id !== row.id);
    if (after === undefined) return [...rest, row];
    if (after === null || after === '') return [row, ...rest];
    const at = rest.findIndex(other => other.id === ids(after));
    if (at < 0) fail(`"after": ${after} is not in the same list.`);
    return [...rest.slice(0, at + 1), row, ...rest.slice(at + 1)];
  }

  /** Changes made in one transaction: all of them, or none. */
  function applyOps(projectId: string, ops: PlanOp[], by: string | null = null): OpsResult {
    if (!Array.isArray(ops) || !ops.length) return { ok: false, error: 'There is nothing to change.' };
    if (ops.length > MAX_OPS) return { ok: false, error: `At most ${MAX_OPS} changes at a time.` };
    let result: OpsResult;
    try {
      result = db.planTransaction((): OpsResult => {
        const stamp = now();
        const refs: Record<string, string> = {};
        const created: string[] = [];
        const previous: Record<string, string> = {};
        let changed = false;
        const ids = (given: string) => refs[given] || given;
        const live = (given: unknown, label = '"id"'): PlanEntryRow => {
          if (typeof given !== 'string' || !given) fail(`${label} must be the id of a phase, an item or a todo.`);
          const row = treeOf(db.listPlanEntries(projectId)).all.get(ids(given as string));
          if (!row) fail(`${label}: there is no ${given} in this plan. read_plan gives the ids.`);
          if (row!.deletedAt) fail(`${label}: ${given} is deleted.`);
          return row!;
        };
        const siblings = (tree: Tree, row: PlanEntryRow): PlanEntryRow[] => (row.kind === 'phase'
          ? tree.phases : row.kind === 'todo' ? tree.todos : tree.items.get(row.phaseId as string) || []);
        const link = (row: PlanEntryRow) => {
          if (!by) return;
          db.insertPlanLink({ projectId, file: row.kind === 'todo' ? 'todos' : 'plan', itemText: row.text, sessionId: by, kind: 'ticked', at: stamp, entryId: row.id });
        };
        const add = (kind: PlanEntryKind, phaseId: string | null, text: unknown, done: boolean | null | undefined, after: string | null | undefined, ref: unknown) => {
          const row: PlanEntryRow = {
            id: newId(), projectId, kind, phaseId, position: 0, text: entryText(text),
            done: kind === 'phase' && (done === null || done === undefined) ? null : done ? 1 : 0,
            createdAt: stamp, createdBy: by, updatedAt: stamp, updatedBy: by, deletedAt: null,
          };
          const tree = treeOf(db.listPlanEntries(projectId));
          const list = placed(siblings(tree, row), row, after, ids);
          row.position = list.indexOf(row);
          db.insertPlanEntry(row);
          renumber(list, stamp, by);
          if (typeof ref === 'string' && ref) refs[ref] = row.id;
          created.push(row.id);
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
              db.updatePlanEntry(row.id, { done, updatedAt: stamp, updatedBy: by });
              if (done) link(row);
              changed = true;
              break;
            }
            case 'set_text': {
              const row = live(op.id);
              const text = entryText(op.text);
              if (row.text === text) break;
              if (!(row.id in previous)) previous[row.id] = row.text;
              db.updatePlanEntry(row.id, { text, updatedAt: stamp, updatedBy: by });
              changed = true;
              break;
            }
            case 'delete': {
              const row = live(op.id);
              const tree = treeOf(db.listPlanEntries(projectId));
              db.updatePlanEntry(row.id, { deletedAt: stamp, updatedAt: stamp, updatedBy: by });
              // A phase goes with its items; restoring it brings back the ones that went with it.
              if (row.kind === 'phase') for (const item of tree.items.get(row.id) || []) db.updatePlanEntry(item.id, { deletedAt: stamp, updatedAt: stamp, updatedBy: by });
              renumber(siblings(tree, row).filter(other => other.id !== row.id), stamp, by);
              changed = true;
              break;
            }
            case 'restore': {
              if (typeof op.id !== 'string' || !op.id) fail('"id" must be the id of a deleted phase, item or todo.');
              const before = treeOf(db.listPlanEntries(projectId));
              const row = before.all.get(ids(op.id));
              if (!row) fail(`"id": there is no ${op.id} in this plan.`);
              if (!row!.deletedAt) break;
              if (row!.kind === 'item' && !before.phases.some(phase => phase.id === row!.phaseId)) fail('Its phase is deleted: restore the phase first.');
              const goneAt = row!.deletedAt;
              db.updatePlanEntry(row!.id, { deletedAt: null, updatedAt: stamp, updatedBy: by });
              if (row!.kind === 'phase') {
                for (const item of before.all.values()) {
                  if (item.kind === 'item' && item.phaseId === row!.id && item.deletedAt === goneAt) db.updatePlanEntry(item.id, { deletedAt: null, updatedAt: stamp, updatedBy: by });
                }
              }
              // Back where it was, as far as the list still goes.
              const tree = treeOf(db.listPlanEntries(projectId));
              const restored = tree.all.get(row!.id)!;
              const list = siblings(tree, restored).filter(other => other.id !== restored.id);
              list.splice(Math.min(row!.position, list.length), 0, restored);
              renumber(list, stamp, by);
              changed = true;
              break;
            }
            case 'move': {
              const row = live(op.id);
              let tree = treeOf(db.listPlanEntries(projectId));
              if (op.phase !== undefined) {
                if (row.kind !== 'item') fail('Only an item moves to another phase.');
                const phase = live(op.phase, '"phase"');
                if (phase.kind !== 'phase') fail(`"phase": ${op.phase} is not a phase.`);
                if (phase.id !== row.phaseId) {
                  const left = siblings(tree, row).filter(other => other.id !== row.id);
                  db.updatePlanEntry(row.id, { phaseId: phase.id, updatedAt: stamp, updatedBy: by });
                  row.phaseId = phase.id;
                  renumber(left, stamp, by);
                  tree = treeOf(db.listPlanEntries(projectId));
                }
              }
              const list = placed(siblings(tree, row), tree.all.get(row.id)!, op.after, ids);
              renumber(list, stamp, by);
              changed = true;
              break;
            }
            default:
              fail(`Unknown change: ${String((op as { op?: unknown }).op)}. One of add_phase, add_item, add_todo, set_done, set_text, delete, restore, move.`);
          }
        }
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

  return { readText, snapshot, entryAtLine, markdown, editText, applyOps, revisions };
}

export type PlanStore = ReturnType<typeof createPlanStore>;
