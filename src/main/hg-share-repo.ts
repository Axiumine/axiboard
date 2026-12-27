// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-repo.ts — where Mercurial's shares are on disk. A share (hg share) is a working copy of its own over
// another repository's history: what Git's worktree is. Mercurial keeps no list of them, so a repository has the
// ones Axiboard made in .hg/axiboard-shares, and the others are found where shares are usually made.

import fs from 'fs';
import path from 'path';
import { writeFileThrough } from './atomic-write';
import { fieldsOf, isList } from '../common/unknown-values';

const RECORDS = 'axiboard-shares';

/** A share Axiboard made: its folder, and the changeset it started at. */
export interface ShareRecord {
  path: string;
  start: string;
}

function isDirectory(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** The path links lead to; one that is not there, as it is written. */
function realOf(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    return path.resolve(file);
  }
}

const samePath = (a: string, b: string): boolean => realOf(a) === realOf(b);

/** The repository a share was made from, or null for a folder that is not a share. */
function sharedSource(dir: string): string | null {
  const meta = path.join(dir, '.hg');
  let text: string;
  try {
    text = fs.readFileSync(path.join(meta, 'sharedpath'), 'utf8');
  } catch {
    return null;
  }
  // Absolute, or relative to the share's own .hg (hg share --relative).
  const store = path.resolve(meta, text.replace(/\r?\n$/, ''));
  return path.basename(store) === '.hg' && isDirectory(store) ? realOf(path.dirname(store)) : null;
}

const recordsFile = (source: string): string => path.join(source, '.hg', RECORDS);

function readRecords(source: string): ShareRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(recordsFile(source), 'utf8'));
  } catch {
    return [];
  }
  if (!isList(parsed)) return [];
  return parsed.map(fieldsOf).flatMap(({ path: folder, start }) => (typeof folder === 'string' && path.isAbsolute(folder) ? [{ path: folder, start: typeof start === 'string' ? start : '' }] : []));
}

function writeRecords(source: string, records: ShareRecord[]): void {
  if (records.length) writeFileThrough(recordsFile(source), `${JSON.stringify(records)}\n`);
  else fs.rmSync(recordsFile(source), { force: true });
}

const others = (source: string, folder: string): ShareRecord[] => readRecords(source).filter((record) => !samePath(record.path, folder));

function addRecord(source: string, record: ShareRecord): void {
  writeRecords(source, [...others(source, record.path), { ...record, path: realOf(record.path) }]);
}

function dropRecord(source: string, folder: string): void {
  writeRecords(source, others(source, folder));
}

function childFolders(dir: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(dir, entry.name));
}

/** The folders shares of `source` are usually made in: beside it, and where the worktree tools put theirs. */
function usualParents(source: string): string[] {
  return [path.dirname(source), `${source}.worktrees`, path.join(source, '.worktrees'), path.join(source, '.repos'), path.join(source, '.claude', 'worktrees')];
}

/**
 * The shares of `source` there are now: those recorded, those among `folders`, and those inside the usual parents
 * and `parents`. Each once, by the path links lead to.
 */
function findShares(source: string, folders: readonly string[], parents: readonly string[]): string[] {
  const real = realOf(source);
  const candidates = [...readRecords(source).map((record) => record.path), ...folders, ...[...usualParents(real), ...parents].flatMap(childFolders)];
  return [...new Set(candidates.map(realOf))].filter((folder) => sharedSource(folder) === real);
}

/** Whether `inner` is `outer` or inside it. */
function holds(outer: string, inner: string): boolean {
  const relative = path.relative(outer, inner);
  return relative === '' || (relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative));
}

/**
 * Delete a share's folder. Only a share of `source` that has no history of its own and does not hold `source`:
 * whatever else is asked for stays where it is.
 */
function removeShareFolder(folder: string, source: string): void {
  const target = realOf(folder);
  const real = realOf(source);
  if (sharedSource(target) !== real || holds(target, real) || fs.existsSync(path.join(target, '.hg', 'store'))) {
    throw new Error('That folder is not a share of this repository');
  }
  fs.rmSync(target, { recursive: true, force: true });
}

/**
 * Turn the share extension on in the share's own settings: without it Mercurial gives a share bookmarks of its
 * own, in the terminal and in the agents' commands too.
 */
function enableShare(folder: string): void {
  fs.appendFileSync(path.join(folder, '.hg', 'hgrc'), '\n[extensions]\nshare =\n');
}

export { isDirectory, realOf, samePath, sharedSource, readRecords, addRecord, dropRecord, findShares, removeShareFolder, enableShare };
