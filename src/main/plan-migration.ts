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

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as planParser from '../../shared/src/plan-parser';
import * as serializer from '../../shared/src/plan-serializer';
import type { PlanDb, PlanImportRow, PlanStoreKind } from './plan-types';
import { toLf } from './plan-store';
import type { PlanOp, PlanStore } from './plan-store';

export const BACKUP_DIR = '.axiboard-backup';
export const PLAN_FILES = ['plan.md', 'plan-tracker.md', 'todos.md'] as const;
export type PlanFile = typeof PLAN_FILES[number];

/** What this module reads of a project row. */
export interface PlanProject {
  id: string;
  name: string;
  root: string;
  planStore?: string | null;
}

export interface PlanMigrationDeps {
  db: PlanDb & { getProject(id: string): PlanProject | null; listProjects(): PlanProject[] };
  store: PlanStore;
  now?: () => string;
  log?: { info?: (...args: unknown[]) => void; error?: (...args: unknown[]) => void };
  /** Told when a straggler was read: which file, and the session that most likely wrote it (null when none runs). */
  onStraggler?: (projectId: string, info: { file: PlanFile; sessionId: string | null }) => void;
}

export type MigrationResult =
  | { ok: true; migrated: boolean; backupDir: string | null }
  | { ok: false; retry: true }
  | { ok: false; retry?: false; error: string };

const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex');

function isDirectory(dir: string): boolean {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

const MISSING = new Set(['ENOENT', 'ENOTDIR']);

/**
 * The file's bytes, or null when it is not there (a folder or a link to
 * nothing is not a file). Any other failure (EACCES, EBUSY...) throws: a file
 * that cannot be read is not a file that is missing, or the move would leave
 * its plan behind.
 */
function readFile(file: string): Buffer | null {
  let stat: fs.Stats;
  try { stat = fs.statSync(file); } catch (err) {
    if (MISSING.has((err as NodeJS.ErrnoException).code || '')) return null;
    throw err;
  }
  if (!stat.isFile()) return null;
  try { return fs.readFileSync(file); } catch (err) {
    if (MISSING.has((err as NodeJS.ErrnoException).code || '')) return null;
    throw err;
  }
}

/** The text of a file, with its line ends as \n (the backup and plan_imports keep the bytes). */
const lfText = (data: Buffer) => toLf(data.toString('utf8'));

/** Written and flushed to the disk before this returns. */
function writeDurable(file: string, data: Buffer | string) {
  const fd = fs.openSync(file, 'w');
  try {
    fs.writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

/** The folder's own entry flushed too, where the system allows it (not on Windows). */
function flushDir(dir: string) {
  let fd: number | null = null;
  try { fd = fs.openSync(dir, 'r'); fs.fsyncSync(fd); } catch {} finally { if (fd !== null) try { fs.closeSync(fd); } catch {} }
}

/** A time for a file name: 2026-12-12T10-30-05-123Z. */
const fileStamp = (iso: string) => iso.replace(/:/g, '-').replace(/\./g, '-');

// --- Reading the old files ---

type FilePhase = { text: string; done: boolean | null; items: { text: string; done: boolean }[] };

/** The first line with text, when it is a level-1 heading: the file's title, which is not kept. */
function titleLine(lines: string[]): number {
  const first = lines.findIndex(line => line.trim());
  return first >= 0 && /^#\s/.test(lines[first].trim()) ? first : -1;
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
  const headed = lines.some(line => line.match(planParser.HEADING_RE)?.[1].length === 2);
  let current: FilePhase | null = null;
  lines.forEach((line, i) => {
    if (i === skip || !line.trim()) return;
    const heading = line.match(planParser.HEADING_RE);
    const box = line.match(planParser.CHECKBOX_RE);
    const boxText = box ? serializer.oneLine(box[4]) : '';
    if (headed) {
      if (heading && heading[1].length === 2) {
        current = { text: serializer.oneLine(heading[4]), done: heading[3] ? heading[3] !== ' ' : null, items: [] };
        if (current.text) phases.push(current); else notes.push(line);
        return;
      }
      if (box && current && boxText) { current.items.push({ text: boxText, done: box[2] !== ' ' }); return; }
    } else if (box && boxText) {
      if (!/^\s/.test(line)) {
        current = { text: boxText, done: box[2] !== ' ', items: [] };
        phases.push(current);
        return;
      }
      if (current) { current.items.push({ text: boxText, done: box[2] !== ' ' }); return; }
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
      if (!fence) fence = fenceMark[1];
      else if (fenceMark[1].startsWith(fence)) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^(#{1,6})\s+(?:\[( |x|X)\]\s+)?(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      const headingText = serializer.oneLine(heading[3]);
      if (heading[1].length === 1) {
        if (!title) title = headingText;
        current = null;
      } else {
        current = headingText ? { text: headingText, done: heading[2] ? heading[2] !== ' ' : null, items: [] } : null;
        if (current) phases.push(current);
      }
      continue;
    }
    const item = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[( |x|X)\]\s+)?(.*)$/.exec(line);
    const itemText = item ? serializer.oneLine(item[2]) : '';
    if (!itemText) continue;
    (current ? current.items : loose).push({ text: itemText, done: item![1] ? item![1] !== ' ' : false });
  }
  const steps = phases.filter(phase => phase.items.length);
  return loose.length ? [{ text: title || serializer.oneLine(fallbackTitle) || 'Plan', done: null, items: loose }, ...steps] : steps;
}

/** The user's notes pad of a project (projects.ts NOTE_FILE): where text that is not a phase, an item or a todo goes. */
export const NOTE_FILE = 'note.md';

/** A section for the note: a heading, and the text under it. */
type NoteSection = { heading: string; text: string };

const README = (date: string) => `# Plan files moved into Axiboard

On ${date} Axiboard moved this project's plan into its own database:

- plan-tracker.md: the phases and their items
- todos.md: the todos
- plan.md: the plan's text, added to the project's note (note.md, the Note
  button), with the lines of the other two that were not a phase, an item or
  a todo

The files in this folder are copies of them, exactly as they were. Axiboard
no longer reads or writes plan.md, plan-tracker.md or todos.md in the project
folder: the Plan tab shows and edits the plan, and sessions change it with
Axiboard's tools (read_plan, update_plan).

To go back to Axiboard 1.5 or earlier, copy these files back into the project folder.
"Export as Markdown" in the Plan tab first writes what changed since.

Axiboard never deletes this folder. Delete it yourself when you no longer need it.
`;

export function createPlanMigration({ db, store, now = () => new Date().toISOString(), log = console, onStraggler = () => {} }: PlanMigrationDeps) {
  /** The error of the last try, by project, for the Plan tab's banner. */
  const errors = new Map<string, string>();

  function backupRoot(project: PlanProject) {
    return path.join(project.root, BACKUP_DIR);
  }

  /**
   * plan-files-<date>, or -2, -3... A folder of an earlier try is used again
   * when the copies it already has are the same files.
   */
  function backupDirFor(project: PlanProject, date: string, files: Map<PlanFile, Buffer>): string {
    for (let n = 1; ; n++) {
      const dir = path.join(backupRoot(project), `plan-files-${date}${n > 1 ? `-${n}` : ''}`);
      if (!fs.existsSync(dir)) return dir;
      const same = [...files].every(([name, data]) => {
        const copy = readFile(path.join(dir, name));
        return !copy || sha256(copy) === sha256(data);
      });
      if (same) return dir;
    }
  }

  /** The copy, flushed and read back. Throws when it does not match. */
  function backUp(dir: string, name: string, data: Buffer) {
    const target = path.join(dir, name);
    const existing = readFile(target);
    if (!existing || sha256(existing) !== sha256(data)) writeDurable(target, data);
    const back = readFile(target);
    if (!back || sha256(back) !== sha256(data)) throw new Error(`The backup of ${name} does not match the file.`);
  }

  /**
   * Adds sections at the end of the project's note, each once: one whose text
   * the note has already is left out, so a try made again adds nothing twice.
   * Written whole through a file beside it, flushed, then renamed over it.
   */
  function addToNote(project: PlanProject, sections: NoteSection[]) {
    const file = path.join(project.root, NOTE_FILE);
    const current = readFile(file);
    const before = current ? current.toString('utf8') : '';
    let note = before;
    for (const { heading, text } of sections) {
      const body = toLf(text).trim();
      if (!body || toLf(note).includes(body)) continue;
      const base = note.replace(/\s+$/, '');
      note = `${base ? `${base}\n\n` : ''}## ${heading}\n\n${body}\n`;
    }
    if (note === before) return;
    const tmp = path.join(project.root, `.${NOTE_FILE}.axiboard-${process.pid}.tmp`);
    try {
      writeDurable(tmp, note);
      fs.renameSync(tmp, file);
    } catch (err) {
      try { fs.unlinkSync(tmp); } catch {}
      throw err;
    }
    flushDir(project.root);
  }

  /**
   * The free text 1.6 kept (plan_docs), when a project still has one: copied
   * into .axiboard-backup/plan-text-<date>.md (flushed and read back), added to
   * the note, then emptied in the database, where its versions stay
   * (plan_doc_revisions) and its whole text (plan_imports, kind 'text').
   * Nothing changes when a step fails: the next start tries again.
   */
  function retireText(project: PlanProject): boolean {
    const row = db.getProject(project.id);
    if (!row || row.planStore !== 'db' || !isDirectory(row.root)) return false;
    const { body } = store.readText(row.id);
    if (!body.trim()) return false;
    const stamp = now();
    const date = stamp.slice(0, 10);
    const data = Buffer.from(body, 'utf8');
    try {
      const dir = backupRoot(row);
      fs.mkdirSync(dir, { recursive: true });
      let name = `plan-text-${date}.md`;
      for (let n = 2; ; n++) {
        const existing = readFile(path.join(dir, name));
        if (!existing || sha256(existing) === sha256(data)) break;
        name = `plan-text-${date}-${n}.md`;
      }
      backUp(dir, name, data);
      flushDir(dir);
      addToNote(row, [{ heading: `The plan's text, moved here from Axiboard's Plan tab (${date})`, text: body }]);
      db.planTransaction(() => {
        db.insertPlanImport({
          projectId: row.id, file: 'plan.md', kind: 'text', importedAt: stamp, sha256: sha256(data),
          content: body, backupPath: path.join(dir, name), revision: store.readText(row.id).revision,
        });
        store.clearText(row.id, null);
      });
    } catch (err) {
      log.error?.(`[plans] could not move the plan's text of ${row.name} into its note`, (err as Error)?.message || String(err));
      return false;
    }
    log.info?.(`[plans] moved the plan's text of ${row.name} into its note; a copy is in ${path.join(backupRoot(row), 'plan-text-*.md')}`);
    return true;
  }

  /** A plan.md 1.6 kept waiting for Use it or Discard: into the note too, as the Plan tab no longer offers them. */
  function notePending(project: PlanProject) {
    for (const row of db.listPlanImports(project.id)) {
      if (row.kind !== 'pending') continue;
      try {
        addToNote(project, [{ heading: `plan.md written by a session after the plan moved into Axiboard (${row.importedAt.slice(0, 16).replace('T', ' ')} UTC)`, text: toLf(row.content) }]);
        db.updatePlanImport(row.id, { kind: 'noted' });
      } catch (err) {
        log.error?.(`[plans] could not move a plan.md of ${project.name} into its note`, (err as Error)?.message || String(err));
      }
    }
  }

  /** Moves one project's files into the database (see the top of this file). */
  function migrateProject(project: PlanProject): MigrationResult {
    if ((project.planStore || 'files') !== 'files') return { ok: true, migrated: false, backupDir: null };
    if (!isDirectory(project.root)) return { ok: false, retry: true };
    const stamp = now();
    const date = stamp.slice(0, 10);
    const files = new Map<PlanFile, Buffer>();
    let backupDir: string | null = null;
    try {
      for (const name of PLAN_FILES) {
        const data = readFile(path.join(project.root, name));
        if (data) files.set(name, data);
      }
      if (files.size) {
        backupDir = backupDirFor(project, date, files);
        fs.mkdirSync(backupDir, { recursive: true });
        for (const [name, data] of files) backUp(backupDir, name, data);
        const readme = path.join(backupDir, 'README.md');
        if (!fs.existsSync(readme)) writeDurable(readme, README(date));
        flushDir(backupDir);
        flushDir(backupRoot(project));
      }
      const text = (name: PlanFile) => { const data = files.get(name); return data ? lfText(data) : ''; };
      const sections: NoteSection[] = [];
      const ops: PlanOp[] = [];
      if (files.has('plan.md')) sections.push({ heading: `plan.md, moved here from the project folder (${date})`, text: text('plan.md') });
      if (files.has('plan-tracker.md')) {
        const { phases, notes } = readTracker(text('plan-tracker.md'));
        phases.forEach((phase, i) => {
          ops.push({ op: 'add_phase', text: phase.text, done: phase.done, ref: `phase-${i}` });
          for (const item of phase.items) ops.push({ op: 'add_item', phase: `phase-${i}`, text: item.text, done: item.done });
        });
        if (notes.length) sections.push({ heading: `Lines of plan-tracker.md that were not a phase or an item (${date})`, text: notes.join('\n') });
      }
      if (files.has('todos.md')) {
        const { todos, notes } = readTodos(text('todos.md'));
        for (const todo of todos) ops.push({ op: 'add_todo', text: todo.text, done: todo.done });
        if (notes.length) sections.push({ heading: `Lines of todos.md that were not a todo (${date})`, text: notes.join('\n') });
      }
      // Before the phases: a failure after it leaves the files, and the next try does not add the note twice.
      addToNote(project, sections);
      db.planTransaction(() => {
        // All of it in one go: no limit on how many entries, or how long a line, the old files had.
        const imported = store.importOps(project.id, ops, null);
        if (!imported.ok) throw new Error(imported.error);
        for (const [name, data] of files) {
          db.insertPlanImport({
            projectId: project.id, file: name, kind: 'migration', importedAt: stamp, sha256: sha256(data),
            content: data.toString('utf8'), backupPath: path.join(backupDir as string, name), revision: null,
          });
        }
        db.setProjectPlanStore(project.id, 'db');
      });
    } catch (err) {
      const message = (err as Error)?.message || String(err);
      errors.set(project.id, message);
      log.error?.(`[plans] could not move the plan of ${project.name} into the database`, message);
      return { ok: false, error: message };
    }
    errors.delete(project.id);
    // Only now, and only a file that did not change since it was read.
    for (const [name, data] of files) {
      const file = path.join(project.root, name);
      // A file changed since it was read stays: it is read as a straggler (the watcher, or the next start).
      try {
        const nowData = readFile(file);
        if (!nowData || sha256(nowData) !== sha256(data)) continue;
        fs.unlinkSync(file);
      } catch (err) { log.error?.(`[plans] could not delete ${file} after the move`, (err as Error).message); }
    }
    if (files.size) log.info?.(`[plans] moved the plan of ${project.name} into the database; backup in ${backupDir}`);
    return { ok: true, migrated: true, backupDir };
  }

  /** Every project still in files; then each one in the database moves a text 1.6 left out of it and looks for stragglers. */
  function migrateAll(): { migrated: string[]; failed: string[]; waiting: string[] } {
    const migrated: string[] = [];
    const failed: string[] = [];
    const waiting: string[] = [];
    let projects: PlanProject[] = [];
    try { projects = db.listProjects(); } catch (err) { log.error?.('[plans] could not list the projects', err); }
    for (const project of projects) {
      const result = migrateProject(project);
      if (!result.ok) (result.retry ? waiting : failed).push(project.id);
      else if (result.migrated) migrated.push(project.id);
      const row = db.getProject(project.id);
      if (row && row.planStore === 'db' && isDirectory(row.root)) {
        retireText(row);
        notePending(row);
        for (const name of PLAN_FILES) {
          try { importStraggler(row, name, null); } catch (err) { log.error?.(`[plans] could not read ${name} of ${row.name}`, err); }
        }
      }
    }
    return { migrated, failed, waiting };
  }

  // --- Stragglers ---

  function latestImport(projectId: string, file: string, test: (row: PlanImportRow) => boolean): PlanImportRow | null {
    const rows = db.listPlanImports(projectId).filter(row => row.file === file && test(row));
    return rows.length ? rows[rows.length - 1] : null;
  }

  /** The file moved into .axiboard-backup/stragglers/<time>-<name>; its new path. */
  function putAway(project: PlanProject, name: string, stamp: string): string {
    const from = path.join(project.root, name);
    const dir = path.join(backupRoot(project), 'stragglers');
    fs.mkdirSync(dir, { recursive: true });
    let to = path.join(dir, `${fileStamp(stamp)}-${name}`);
    for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${fileStamp(stamp)}-${n}-${name}`);
    try {
      fs.renameSync(from, to);
    } catch {
      // Another disk, or the file is held open: copy it, then delete it.
      fs.copyFileSync(from, to);
      fs.unlinkSync(from);
    }
    return to;
  }

  /**
   * A plan file found in a project whose plan is in the database. `sessionId`
   * is credited with its ticks. The file is read, its changes go into the
   * plan, and then it moves into the backup folder; if a session wrote it again
   * in between, the moved copy is read too.
   */
  function importStraggler(project: PlanProject, name: PlanFile, sessionId: string | null): { imported: boolean } {
    const row = db.getProject(project.id);
    if (!row || row.planStore !== 'db') return { imported: false };
    const file = path.join(project.root, name);
    const data = readFile(file);
    if (!data) return { imported: false };
    const hash = sha256(data);
    const known = latestImport(project.id, name, imp => imp.sha256 === hash && imp.kind !== 'text');
    if (known) {
      // Read before (a crash between the import and the delete, or the same file written again).
      try { fs.unlinkSync(file); } catch (err) { log.error?.(`[plans] could not delete ${file}`, (err as Error).message); }
      return { imported: false };
    }
    const stamp = now();
    let result = readStraggler(project, name, data, sessionId, stamp);
    const moved = putAway(project, name, stamp);
    db.updatePlanImport(result.importId, { backupPath: moved });
    // Written again between the read and the move: what the move took is read as well.
    for (let tries = 0; tries < 5; tries++) {
      const after = readFile(moved);
      if (!after || sha256(after) === result.hash) break;
      result = readStraggler(project, name, after, sessionId, now());
      db.updatePlanImport(result.importId, { backupPath: moved });
    }
    log.info?.(`[plans] read ${name} written after the move into the plan of ${project.name}`);
    onStraggler(project.id, { file: name, sessionId });
    return { imported: true };
  }

  /** One version of a straggling file into the plan (a plan.md into the note), and kept (plan_imports) as what the next one is compared with. */
  function readStraggler(project: PlanProject, name: PlanFile, data: Buffer, sessionId: string | null, stamp: string) {
    const hash = sha256(data);
    const text = lfText(data);
    if (name === 'plan.md') addToNote(project, [{ heading: `plan.md written by a session after the plan moved into Axiboard (${stamp.slice(0, 16).replace('T', ' ')} UTC)`, text }]);
    const importId = db.planTransaction(() => {
      if (name !== 'plan.md') {
        const result = store.importOps(project.id, straggledOps(project.id, name, text), sessionId);
        if (!result.ok) throw new Error(result.error);
      }
      return db.insertPlanImport({
        projectId: project.id, file: name, kind: 'straggler', importedAt: stamp,
        sha256: hash, content: data.toString('utf8'), backupPath: null, revision: null,
      });
    });
    return { importId, hash };
  }

  /**
   * What a straggling tracker or todos file changed since the last version
   * Axiboard read of it (at the move, or the last straggler): a line added is
   * added, or ticked when the plan has it already unticked and the line is
   * ticked; a tick or an untick since is made on the entry of the same text, if
   * the plan still has it. Nothing is deleted, and an entry deleted or renamed
   * in the plan meanwhile is not brought back.
   */
  function straggledOps(projectId: string, name: PlanFile, text: string): PlanOp[] {
    const base = latestImport(projectId, name, imp => imp.kind === 'migration' || imp.kind === 'straggler');
    const before = base ? toLf(base.content) : '';
    const shot = store.snapshot(projectId);
    const ops: PlanOp[] = [];
    const key = (value: string) => serializer.oneLine(value);
    const tick = (id: string, done: boolean, was: boolean | null | undefined, now: boolean | null | undefined) => {
      if (now === was || now === null || now === undefined) return;
      ops.push({ op: 'set_done', id, done });
    };
    if (name === 'todos.md') {
      const old = new Map(readTodos(before).todos.map(todo => [key(todo.text), todo.done]));
      const seen = new Set<string>();
      for (const todo of readTodos(text).todos) {
        const k = key(todo.text);
        if (seen.has(k)) continue;
        seen.add(k);
        const found = shot.todos.find(t => key(t.text) === k);
        if (!old.has(k)) {
          if (!found) ops.push({ op: 'add_todo', text: todo.text, done: todo.done });
          else if (todo.done && !found.done) ops.push({ op: 'set_done', id: found.id, done: true });
          continue;
        }
        if (found && todo.done !== old.get(k) && found.done !== todo.done) tick(found.id, todo.done, old.get(k), todo.done);
      }
      return ops;
    }
    const oldPhases = new Map(readTracker(before).phases.map(phase => [key(phase.text), phase]));
    readTracker(text).phases.forEach((phase, i) => {
      const k = key(phase.text);
      const was = oldPhases.get(k);
      let found = shot.plan.phases.find(p => key(p.title) === k);
      let phaseRef: string | null = found ? found.id : null;
      if (!was && !found) {
        phaseRef = `straggler-${i}`;
        ops.push({ op: 'add_phase', text: phase.text, done: phase.done, ref: phaseRef });
      } else if (!was && found && phase.done === true && found.headingDone !== true) {
        ops.push({ op: 'set_done', id: found.id, done: true });
      } else if (was && found && phase.done !== was.done && phase.done !== null && found.headingDone !== phase.done) {
        tick(found.id, phase.done, was.done, phase.done);
      }
      // A phase the plan no longer has (deleted or renamed there) is not brought back, nor are its items.
      if (!phaseRef) return;
      const oldItems = new Map((was?.items || []).map(item => [key(item.text), item.done]));
      for (const item of phase.items) {
        const ik = key(item.text);
        const inPlan = found?.items.find(it => key(it.text) === ik);
        if (!oldItems.has(ik)) {
          if (!inPlan) ops.push({ op: 'add_item', phase: phaseRef, text: item.text, done: item.done });
          else if (item.done && !inPlan.done) ops.push({ op: 'set_done', id: inPlan.id, done: true });
          continue;
        }
        if (inPlan && item.done !== oldItems.get(ik) && inPlan.done !== item.done) tick(inPlan.id, item.done, oldItems.get(ik), item.done);
      }
      found = undefined;
    });
    return ops;
  }

  // --- Exports and the backup folder ---

  /**
   * The plan as plan-tracker.md and todos.md, the files of 1.5 and earlier,
   * into .axiboard-backup/<prefix>-<time>/: for git, for sharing, or to go back.
   */
  function exportFiles(project: PlanProject, prefix = 'export'): { ok: true; dir: string } | { error: string } {
    if (!isDirectory(project.root)) return { error: `The project folder is not there: ${project.root}` };
    return exportFilesTo(project, path.join(backupRoot(project), `${prefix}-${fileStamp(now())}`));
  }

  /** The same files into a folder of the caller's (made here), flushed to the disk. */
  function exportFilesTo(project: PlanProject, dir: string): { ok: true; dir: string } | { error: string } {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const texts = store.markdown(project.id, project.name);
      for (const name of ['plan-tracker.md', 'todos.md'] as const) writeDurable(path.join(dir, name), texts[name]);
      flushDir(dir);
    } catch (err) {
      return { error: (err as Error).message };
    }
    return { ok: true, dir };
  }

  /** The folder with the backup of the move, when the project has one. */
  function backupDir(projectId: string): string | null {
    const moved = db.listPlanImports(projectId).filter(imp => imp.kind === 'migration' && imp.backupPath);
    return moved.length ? path.dirname(moved[moved.length - 1].backupPath as string) : null;
  }

  function storeOf(projectId: string): PlanStoreKind {
    const row = db.getProject(projectId);
    return row?.planStore === 'db' ? 'db' : 'files';
  }

  return {
    migrateProject, migrateAll, retireText, importStraggler, addToNote, exportFiles, exportFilesTo, backupDir, storeOf,
    stamp: () => fileStamp(now()),
    errorOf: (projectId: string) => errors.get(projectId) || null,
  };
}

export type PlanMigration = ReturnType<typeof createPlanMigration>;
