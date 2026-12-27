// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of the plan's migration (plan-migration.ts): read, written so that they are on the disk, copied into the
// backup folder and put away.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';
import { toLf } from './plan-store';
import { BACKUP_DIR, PLAN_FILES, type PlanFile, type PlanProject } from './plan-migration-context';

export const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex');

export function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

const MISSING = new Set(['ENOENT', 'ENOTDIR']);

/**
 * The file's bytes, or null when it is not there (a folder or a link to
 * nothing is not a file). Any other failure (EACCES, EBUSY...) throws: a file
 * that cannot be read is not a file that is missing, or the move would leave
 * its plan behind.
 */
export function readFile(file: string): Buffer | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch (err) {
    if (MISSING.has(codeOf(err) || '')) return null;
    throw err;
  }
  if (!stat.isFile()) return null;
  try {
    return fs.readFileSync(file);
  } catch (err) {
    if (MISSING.has(codeOf(err) || '')) return null;
    throw err;
  }
}

/** The text of a file, with its line ends as \n (the backup and plan_imports keep the bytes). */
export const lfText = (data: Buffer): string => toLf(data.toString('utf8'));

/** Written and flushed to the disk before this returns. */
export function writeDurable(file: string, data: Buffer | string): void {
  const fd = fs.openSync(file, 'w');
  try {
    fs.writeSync(fd, typeof data === 'string' ? Buffer.from(data, 'utf8') : data);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function closeQuietly(fd: number): void {
  try {
    fs.closeSync(fd);
  } catch {
    /* the flush is over: nothing depends on the close */
  }
}

/** The folder's own entry flushed too, where the system allows it (not on Windows). */
export function flushDir(dir: string): void {
  let fd: number | null = null;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch {
    /* this system flushes no folder */
  } finally {
    if (fd !== null) closeQuietly(fd);
  }
}

/** A time for a file name: 2026-12-12T10-30-05-123Z. */
export const fileStamp = (iso: string): string => iso.replace(/:/g, '-').replace(/\./g, '-');

export function backupRoot(project: PlanProject): string {
  return path.join(project.root, BACKUP_DIR);
}

/**
 * plan-files-<date>, or -2, -3... A folder of an earlier try is used again
 * when the copies it already has are the same files.
 */
function backupDirFor(project: PlanProject, date: string, files: Map<PlanFile, Buffer>): string {
  for (let n = 1; ; n++) {
    const suffix = n > 1 ? `-${n}` : '';
    const dir = path.join(backupRoot(project), `plan-files-${date}${suffix}`);
    if (!fs.existsSync(dir)) return dir;
    const same = [...files].every(([name, data]) => {
      const copy = readFile(path.join(dir, name));
      return !copy || sha256(copy) === sha256(data);
    });
    if (same) return dir;
  }
}

/** The copy, flushed and read back. Throws when it does not match. */
export function backUp(dir: string, name: string, data: Buffer): void {
  const target = path.join(dir, name);
  const existing = readFile(target);
  if (!existing || sha256(existing) !== sha256(data)) writeDurable(target, data);
  const back = readFile(target);
  if (!back || sha256(back) !== sha256(data)) throw new Error(`The backup of ${name} does not match the file.`);
}

const README = (date: string): string => `# Plan files moved into Axiboard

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

/** The plan files the project folder has. */
export function planFilesOf(project: PlanProject): Map<PlanFile, Buffer> {
  const files = new Map<PlanFile, Buffer>();
  for (const name of PLAN_FILES) {
    const data = readFile(path.join(project.root, name));
    if (data) files.set(name, data);
  }
  return files;
}

/** Copies of the files, with a README, in a folder of their own; returns the folder. */
export function backUpPlanFiles(project: PlanProject, date: string, files: Map<PlanFile, Buffer>): string {
  const dir = backupDirFor(project, date, files);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, data] of files) backUp(dir, name, data);
  const readme = path.join(dir, 'README.md');
  if (!fs.existsSync(readme)) writeDurable(readme, README(date));
  flushDir(dir);
  flushDir(backupRoot(project));
  return dir;
}

/** The file moved into .axiboard-backup/stragglers/<time>-<name>; its new path. */
export function putAway(project: PlanProject, name: string, stamp: string): string {
  const from = path.join(project.root, name);
  const dir = path.join(backupRoot(project), 'stragglers');
  fs.mkdirSync(dir, { recursive: true });
  let to = path.join(dir, `${fileStamp(stamp)}-${name}`);
  let n = 2;
  while (fs.existsSync(to)) {
    to = path.join(dir, `${fileStamp(stamp)}-${n}-${name}`);
    n += 1;
  }
  try {
    fs.renameSync(from, to);
  } catch {
    // Another disk, or the file is held open: copy it, then delete it.
    fs.copyFileSync(from, to);
    fs.unlinkSync(from);
  }
  return to;
}
