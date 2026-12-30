// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The move of a project's plan from its files into the database, once, with a
// backup; the files a session still writes after it; and the text 1.6 kept.
//
// Up to 1.5 a project's plan was plan.md (its text), plan-tracker.md (the
// phases and their items) and todos.md, in the project folder. For each
// project still so (projects.planStore = 'files'), and for each of the three
// files it has:
//   1. the file is copied into <project folder>/.axiboard-backup/plan-files-<date>/,
//      flushed to the disk and read back: the copy must have the same hash;
//   2. what is text and not a phase, an item or a todo (plan.md, and the lines
//      of the other two that are neither) is added to the project's note
//      (note.md, the Note button), each section once;
//   3. the phases, items and todos are read into the database in one
//      transaction, which also keeps each file's whole text (plan_imports) and
//      sets planStore = 'db';
//   4. only then is the file deleted, and only if it did not change meanwhile.
// A failure before 3 leaves the plan in its files: it is read (not changed)
// from them, and the error is shown with a Retry; a note section added before
// it is not added again by the next try. A folder that is not there (a drive
// not mounted) is tried again when it is back. A crash between 3 and 4 leaves a
// file whose hash is the imported one: the next look deletes it.
//
// The plan has no free text any more. 1.6 kept one in the database
// (plan_docs): at startup it is copied into
// .axiboard-backup/plan-text-<date>.md, added to the note, and emptied.
//
// A session started before the update keeps the old rules and may write the
// files again (herdr-core keeps sessions running through an update). Such a
// file is a straggler: its new phases, items, todos and ticks are added (none
// is deleted), a plan.md goes into the note, and the file moves into
// .axiboard-backup/stragglers/.

import fs from 'fs';
import path from 'path';
import * as planParser from '../../shared/src/plan-parser';
import * as serializer from '../../shared/src/plan-serializer';
import { fieldsOf, messageOf } from '../common/unknown-values';
import type { PlanImportRow } from './plan-types';
import { toLf, type PlanOp, type PlanSnapshot } from './plan-store';
import { PLAN_FILES, type MigrationContext, type MigrationResult, type PlanFile, type PlanMigrationDeps, type PlanProject } from './plan-migration-context';
import { backUpPlanFiles, fileStamp, isDirectory, lfText, planFilesOf, putAway, readFile, sha256 } from './plan-migration-files';
import { addToNote, notePending, retireText, type NoteSection } from './plan-migration-note';
import { backupDir, exportFiles, exportFilesTo, storeOf } from './plan-migration-export';
import { present } from '../common/present';

export * from './plan-migration-context';

// --- Reading the old files ---

type FilePhase = { text: string; done: boolean | null; items: { text: string; done: boolean }[] };

/** The first line with text, when it is a level-1 heading: the file's title, which is not kept. */
function titleLine(lines: string[]): number {
  const first = lines.findIndex((line) => line.trim());
  return first >= 0 && /^#\s/.test(present(lines[first], 'title line').trim()) ? first : -1;
}

/**
 * The phases of a tracker, read as plan-parser reads them, and the lines it
 * leaves out. A checkbox under a top-level item of a tracker without phase
 * headings becomes an item of that phase (the parser did not show it).
 */
export function readTracker(text: string): { phases: FilePhase[]; notes: string[] } {
  const lines = text.split(/\r?\n/);
  const skip = titleLine(lines);
  const phases: FilePhase[] = [];
  const notes: string[] = [];
  const headed = lines.some((line) => line.match(planParser.HEADING_RE)?.[1] === '##');
  let current: FilePhase | null = null;
  lines.forEach((line, i) => {
    if (i === skip || !line.trim()) return;
    const heading = line.match(planParser.HEADING_RE);
    const box = line.match(planParser.CHECKBOX_RE);
    const boxText = box ? serializer.oneLine(box[4]) : '';
    if (headed) {
      if (heading && heading[1] === '##') {
        current = { text: serializer.oneLine(heading[4]), done: heading[3] ? heading[3] !== ' ' : null, items: [] };
        if (current.text) phases.push(current);
        else notes.push(line);
        return;
      }
      if (box && current && boxText) {
        current.items.push({ text: boxText, done: box[2] !== ' ' });
        return;
      }
    } else if (box && boxText) {
      // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character at the start of the line, with nothing repeated
      if (!/^\s/.test(line)) {
        current = { text: boxText, done: box[2] !== ' ', items: [] };
        phases.push(current);
        return;
      }
      if (current) {
        current.items.push({ text: boxText, done: box[2] !== ' ' });
        return;
      }
    }
    notes.push(line);
  });
  return { phases, notes };
}

/** The todos of a todos file, and the lines that are not one. */
export function readTodos(text: string): { todos: { text: string; done: boolean }[]; notes: string[] } {
  const lines = text.split(/\r?\n/);
  const skip = titleLine(lines);
  const todos: { text: string; done: boolean }[] = [];
  const notes: string[] = [];
  lines.forEach((line, i) => {
    if (i === skip || !line.trim()) return;
    const box = line.match(planParser.CHECKBOX_RE);
    const boxText = box ? serializer.oneLine(box[4]) : '';
    if (box && boxText) todos.push({ text: boxText, done: box[2] !== ' ' });
    else notes.push(line);
  });
  return { todos, notes };
}

/**
 * The phases of a plan written as text (a plan-mode plan of Claude Code): each
 * heading of level 2 or deeper with list items under it is a phase, and those
 * items (bullets, numbered steps or checkboxes, at any depth) are its items.
 * Items before the first such heading make a phase named after the plan's
 * title (its level-1 heading, else `fallbackTitle`). Code blocks are skipped,
 * and a heading with no items is left out.
 */
export function readPlanSteps(text: string, fallbackTitle: string): FilePhase[] {
  const phases: FilePhase[] = [];
  const loose: FilePhase['items'] = [];
  let title = '';
  let current: FilePhase | null = null;
  let fence: string | null = null;
  for (const line of toLf(text).split('\n')) {
    const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMark) {
      const mark = present(fenceMark[1], 'fence mark');
      if (!fence) fence = mark;
      else if (mark.startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,6})\s+(?:\[([ xX])]\s+)?(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      const headingText = serializer.oneLine(heading[3]);
      if (heading[1] === '#') {
        if (!title) title = headingText;
        current = null;
      } else {
        current = headingText ? { text: headingText, done: heading[2] ? heading[2] !== ' ' : null, items: [] } : null;
        if (current) phases.push(current);
      }
      continue;
    }
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[([ xX])]\s+)?(.*)$/.exec(line);
    const itemText = item ? serializer.oneLine(item[2]) : '';
    if (!item || !itemText) continue;
    (current ? current.items : loose).push({ text: itemText, done: item[1] ? item[1] !== ' ' : false });
  }
  const steps = phases.filter((phase) => phase.items.length);
  return loose.length ? [{ text: title || serializer.oneLine(fallbackTitle) || 'Plan', done: null, items: loose }, ...steps] : steps;
}

// --- The move ---

/** What the old files become: the changes to the plan, and the text that goes into the note. */
interface Moved {
  ops: PlanOp[];
  sections: NoteSection[];
}

function fromTracker(text: string, date: string, { ops, sections }: Moved): void {
  const { phases, notes } = readTracker(text);
  phases.forEach((phase, i) => {
    ops.push({ op: 'add_phase', text: phase.text, done: phase.done, ref: `phase-${i}` });
    for (const item of phase.items) ops.push({ op: 'add_item', phase: `phase-${i}`, text: item.text, done: item.done });
  });
  if (notes.length) sections.push({ heading: `Lines of plan-tracker.md that were not a phase or an item (${date})`, text: notes.join('\n') });
}

function fromTodos(text: string, date: string, { ops, sections }: Moved): void {
  const { todos, notes } = readTodos(text);
  for (const todo of todos) ops.push({ op: 'add_todo', text: todo.text, done: todo.done });
  if (notes.length) sections.push({ heading: `Lines of todos.md that were not a todo (${date})`, text: notes.join('\n') });
}

function movedContent(files: Map<PlanFile, Buffer>, date: string): Moved {
  const [planMd, trackerMd, todosMd] = [files.get('plan.md'), files.get('plan-tracker.md'), files.get('todos.md')];
  const moved: Moved = { ops: [], sections: [] };
  if (planMd) moved.sections.push({ heading: `plan.md, moved here from the project folder (${date})`, text: lfText(planMd) });
  if (trackerMd) fromTracker(lfText(trackerMd), date, moved);
  if (todosMd) fromTodos(lfText(todosMd), date, moved);
  return moved;
}

/** One transaction: the plan's entries, the whole text of each file, and the project's plan is in the database. */
function intoDatabase({ db, store }: MigrationContext, project: PlanProject, move: { files: Map<PlanFile, Buffer>; ops: PlanOp[]; stamp: string; backupDir: string | null }): void {
  db.planTransaction(() => {
    // All of it in one go: no limit on how many entries, or how long a line, the old files had.
    const imported = store.importOps(project.id, move.ops, null);
    if (!imported.ok) throw new Error(imported.error);
    for (const [name, data] of move.files) {
      db.insertPlanImport({
        projectId: project.id,
        file: name,
        kind: 'migration',
        importedAt: move.stamp,
        sha256: sha256(data),
        content: data.toString('utf8'),
        backupPath: path.join(String(move.backupDir), name),
        revision: null,
      });
    }
    db.setProjectPlanStore(project.id, 'db');
  });
}

/** Only now, and only a file that did not change since it was read. */
function deleteMoved({ log }: MigrationContext, project: PlanProject, files: Map<PlanFile, Buffer>): void {
  for (const [name, data] of files) {
    const file = path.join(project.root, name);
    // A file changed since it was read stays: it is read as a straggler (the watcher, or the next start).
    try {
      const nowData = readFile(file);
      if (!nowData || sha256(nowData) !== sha256(data)) continue;
      fs.unlinkSync(file);
    } catch (err) {
      log.error?.(`[plans] could not delete ${file} after the move`, messageOf(err));
    }
  }
}

/** Moves one project's files into the database (see the top of this file). */
function migrateProject(ctx: MigrationContext, project: PlanProject): MigrationResult {
  if ((project.planStore || 'files') !== 'files') return { ok: true, migrated: false, backupDir: null };
  if (!isDirectory(project.root)) return { ok: false, retry: true };
  const stamp = ctx.now();
  const date = stamp.slice(0, 10);
  let files: Map<PlanFile, Buffer>;
  let backupDir: string | null = null;
  try {
    files = planFilesOf(project);
    if (files.size) backupDir = backUpPlanFiles(project, date, files);
    const { ops, sections } = movedContent(files, date);
    // Before the phases: a failure after it leaves the files, and the next try does not add the note twice.
    addToNote(project, sections);
    intoDatabase(ctx, project, { files, ops, stamp, backupDir });
  } catch (err) {
    const message = String(fieldsOf(err).message || err);
    ctx.errors.set(project.id, message);
    ctx.log.error?.(`[plans] could not move the plan of ${project.name} into the database`, message);
    return { ok: false, error: message };
  }
  ctx.errors.delete(project.id);
  deleteMoved(ctx, project, files);
  if (files.size) ctx.log.info?.(`[plans] moved the plan of ${project.name} into the database; backup in ${backupDir}`);
  return { ok: true, migrated: true, backupDir };
}

/** What a project already in the database may still have: a text 1.6 left out of it, and stragglers. */
function lookAfter(ctx: MigrationContext, row: PlanProject): void {
  retireText(ctx, row);
  notePending(ctx, row);
  for (const name of PLAN_FILES) {
    try {
      importStraggler(ctx, row, name, null);
    } catch (err) {
      ctx.log.error?.(`[plans] could not read ${name} of ${row.name}`, err);
    }
  }
}

/** Every project still in files; then each one in the database moves a text 1.6 left out of it and looks for stragglers. */
function migrateAll(ctx: MigrationContext): { migrated: string[]; failed: string[]; waiting: string[] } {
  const migrated: string[] = [];
  const failed: string[] = [];
  const waiting: string[] = [];
  let projects: PlanProject[] = [];
  try {
    projects = ctx.db.listProjects();
  } catch (err) {
    ctx.log.error?.('[plans] could not list the projects', err);
  }
  for (const project of projects) {
    const result = migrateProject(ctx, project);
    if (!result.ok) (result.retry ? waiting : failed).push(project.id);
    else if (result.migrated) migrated.push(project.id);
    const row = ctx.db.getProject(project.id);
    if (row && row.planStore === 'db' && isDirectory(row.root)) lookAfter(ctx, row);
  }
  return { migrated, failed, waiting };
}

// --- Stragglers ---

function latestImport({ db }: MigrationContext, projectId: string, file: string, test: (row: PlanImportRow) => boolean): PlanImportRow | null {
  const rows = db.listPlanImports(projectId).filter((row) => row.file === file && test(row));
  return rows.at(-1) ?? null;
}

const key = (value: string): string => serializer.oneLine(value);

// The callers have seen that the line's tick is a change, and not null.
const tick = (id: string, done: boolean): PlanOp => ({ op: 'set_done', id, done });

type InPlan = { id: string; done: boolean } | undefined;

type Addition = Extract<PlanOp, { op: 'add_item' | 'add_todo' }> & { done: boolean };

/** A line the last version did not have: added, or ticked when the plan has it already unticked and the line is ticked. */
function addedLine(found: InPlan, add: Addition): PlanOp[] {
  return found ? [tick(found.id, true)].filter(() => add.done && !found.done) : [add];
}

/** A tick or an untick made on a line since the last version, on an entry the plan still has. */
function changedTick(found: InPlan, line: { done: boolean }, was: boolean | undefined): PlanOp[] {
  return found && line.done !== was && found.done !== line.done ? [tick(found.id, line.done)] : [];
}

function todoChanges(shot: PlanSnapshot, before: string, text: string): PlanOp[] {
  const old = new Map(readTodos(before).todos.map((todo) => [key(todo.text), todo.done]));
  const seen = new Set<string>();
  const ops: PlanOp[] = [];
  for (const todo of readTodos(text).todos) {
    const k = key(todo.text);
    if (seen.has(k)) continue;
    seen.add(k);
    const found = shot.todos.find((t) => key(t.text) === k);
    if (old.has(k)) ops.push(...changedTick(found, todo, old.get(k)));
    else ops.push(...addedLine(found, { op: 'add_todo', text: todo.text, done: todo.done }));
  }
  return ops;
}

type PhaseInPlan = PlanSnapshot['plan']['phases'][number];

/** The tick of the heading of a phase the plan has: one made since the last version, or a new phase's own. */
function headingChanges(phase: FilePhase, was: FilePhase | undefined, found: PhaseInPlan): PlanOp[] {
  const changed = was ? phase.done !== was.done : phase.done === true;
  return changed && phase.done !== null && found.headingDone !== phase.done ? [tick(found.id, phase.done)] : [];
}

/** The items of a phase, `ref` naming it in the plan (`found` is undefined for one added now). */
function itemChanges(phase: FilePhase, was: FilePhase | undefined, found: PhaseInPlan | undefined, ref: string): PlanOp[] {
  const oldItems = new Map((was?.items || []).map((item) => [key(item.text), item.done]));
  return phase.items.flatMap((item) => {
    const ik = key(item.text);
    const inPlan = found?.items.find((it) => key(it.text) === ik);
    if (oldItems.has(ik)) return changedTick(inPlan, item, oldItems.get(ik));
    return addedLine(inPlan, { op: 'add_item', phase: ref, text: item.text, done: item.done });
  });
}

function phaseChanges(shot: PlanSnapshot, phase: FilePhase, was: FilePhase | undefined, index: number): PlanOp[] {
  const found = shot.plan.phases.find((p) => key(p.title) === key(phase.text));
  if (found) return [...headingChanges(phase, was, found), ...itemChanges(phase, was, found, found.id)];
  // A phase the plan no longer has (deleted or renamed there) is not brought back, nor are its items.
  if (was) return [];
  const ref = `straggler-${index}`;
  return [{ op: 'add_phase', text: phase.text, done: phase.done, ref }, ...itemChanges(phase, was, undefined, ref)];
}

/**
 * What a straggling tracker or todos file changed since the last version
 * Axiboard read of it (at the move, or the last straggler): a line added is
 * added, or ticked when the plan has it already unticked and the line is
 * ticked; a tick or an untick since is made on the entry of the same text, if
 * the plan still has it. Nothing is deleted, and an entry deleted or renamed
 * in the plan meanwhile is not brought back.
 */
function straggledOps(ctx: MigrationContext, projectId: string, name: PlanFile, text: string): PlanOp[] {
  const base = latestImport(ctx, projectId, name, (imp) => imp.kind === 'migration' || imp.kind === 'straggler');
  const before = base ? toLf(base.content) : '';
  const shot = ctx.store.snapshot(projectId);
  if (name === 'todos.md') return todoChanges(shot, before, text);
  const oldPhases = new Map(readTracker(before).phases.map((phase) => [key(phase.text), phase]));
  return readTracker(text).phases.flatMap((phase, i) => phaseChanges(shot, phase, oldPhases.get(key(phase.text)), i));
}

/** One version of a straggling file, and who is credited with its ticks. */
interface Straggler {
  name: PlanFile;
  data: Buffer;
  sessionId: string | null;
  stamp: string;
}

/** One version of a straggling file into the plan (a plan.md into the note), and kept (plan_imports) as what the next one is compared with. */
function readStraggler(ctx: MigrationContext, project: PlanProject, { name, data, sessionId, stamp }: Straggler) {
  const { db, store } = ctx;
  const hash = sha256(data);
  const text = lfText(data);
  if (name === 'plan.md') addToNote(project, [{ heading: `plan.md written by a session after the plan moved into Axiboard (${stamp.slice(0, 16).replace('T', ' ')} UTC)`, text }]);
  const importId = db.planTransaction(() => {
    if (name !== 'plan.md') {
      const result = store.importOps(project.id, straggledOps(ctx, project.id, name, text), sessionId);
      if (!result.ok) throw new Error(result.error);
    }
    return db.insertPlanImport({
      projectId: project.id,
      file: name,
      kind: 'straggler',
      importedAt: stamp,
      sha256: hash,
      content: data.toString('utf8'),
      backupPath: null,
      revision: null,
    });
  });
  return { importId, hash };
}

/** Delete a file Axiboard has read already: a crash between the import and the delete, or the same file written again. */
function deleteRead({ log }: MigrationContext, file: string): void {
  try {
    fs.unlinkSync(file);
  } catch (err) {
    log.error?.(`[plans] could not delete ${file}`, messageOf(err));
  }
}

/**
 * A plan file found in a project whose plan is in the database. `sessionId`
 * is credited with its ticks. The file is read, its changes go into the
 * plan, and then it moves into the backup folder; if a session wrote it again
 * in between, the moved copy is read too.
 */
function importStraggler(ctx: MigrationContext, project: PlanProject, name: PlanFile, sessionId: string | null): { imported: boolean } {
  const { db, log, now } = ctx;
  const row = db.getProject(project.id);
  if (!row || row.planStore !== 'db') return { imported: false };
  const file = path.join(project.root, name);
  const data = readFile(file);
  if (!data) return { imported: false };
  const hash = sha256(data);
  const known = latestImport(ctx, project.id, name, (imp) => imp.sha256 === hash && imp.kind !== 'text');
  if (known) {
    deleteRead(ctx, file);
    return { imported: false };
  }
  const stamp = now();
  let result = readStraggler(ctx, project, { name, data, sessionId, stamp });
  const moved = putAway(project, name, stamp);
  db.updatePlanImport(result.importId, { backupPath: moved });
  // Written again between the read and the move: what the move took is read as well.
  for (let tries = 0; tries < 5; tries++) {
    const after = readFile(moved);
    if (!after || sha256(after) === result.hash) break;
    result = readStraggler(ctx, project, { name, data: after, sessionId, stamp: now() });
    db.updatePlanImport(result.importId, { backupPath: moved });
  }
  log.info?.(`[plans] read ${name} written after the move into the plan of ${project.name}`);
  ctx.onStraggler(project.id, { file: name, sessionId });
  return { imported: true };
}

export function createPlanMigration({ db, store, now = () => new Date().toISOString(), log = console, onStraggler = () => {} }: PlanMigrationDeps) {
  const ctx: MigrationContext = { db, store, now, log, onStraggler, errors: new Map() };
  return {
    migrateProject: (project: PlanProject) => migrateProject(ctx, project),
    migrateAll: () => migrateAll(ctx),
    retireText: (project: PlanProject) => retireText(ctx, project),
    importStraggler: (project: PlanProject, name: PlanFile, sessionId: string | null) => importStraggler(ctx, project, name, sessionId),
    addToNote,
    exportFiles: (project: PlanProject, prefix?: string) => exportFiles(ctx, project, prefix),
    exportFilesTo: (project: PlanProject, dir: string) => exportFilesTo(ctx, project, dir),
    backupDir: (projectId: string) => backupDir(ctx, projectId),
    storeOf: (projectId: string) => storeOf(ctx, projectId),
    stamp: () => fileStamp(ctx.now()),
    errorOf: (projectId: string) => ctx.errors.get(projectId) || null,
  };
}

export type PlanMigration = ReturnType<typeof createPlanMigration>;
