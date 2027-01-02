// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One file, one graph (knowledge.ts): the block a folder's .cbmignore keeps, which leaves out of its graph the
// folders inside it that have a graph of their own.

import fs from 'node:fs';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { hgTracks, keepOutOfHg } from './local-ignore';
import { deps, memory } from './knowledge-state';
import { allKnowledgeFolders, isInsidePath, realOrResolved } from './knowledge-folders';
import { byCodeUnit, withoutTrailing } from './knowledge-text';
import type { FolderEntry } from './knowledge-types';
import { fileText, type FileText } from './text-bytes';

// The block of .cbmignore this module keeps: the folders inside that have a graph of their own.
const IGNORE_FILE = '.cbmignore';
const IGNORE_START = '# axiboard:managed start (folders with a code graph of their own; kept by Axiboard)';
const IGNORE_END = '# axiboard:managed end';
// The folder plan-migration.ts keeps the old plan files in (its BACKUP_DIR).
const PLAN_BACKUP_DIR = '.axiboard-backup';

/**
 * The folders that sit inside it and have a graph of their own, relative to
 * it: they are left out of its graph. Across every project, since a folder has
 * one graph whichever project it is in. A folder without a graph (the code
 * graph off in its projects, never indexed) stays in the graph around it.
 */
export function foldersToLeaveOut(folderPath: string, known: Map<string, FolderEntry> = allKnowledgeFolders()): string[] {
  const real = realOrResolved(folderPath);
  const out: string[] = [];
  for (const entry of known.values()) {
    if (entry.path === folderPath || !entry.indexed) continue;
    const childReal = realOrResolved(entry.path);
    if (!isInsidePath(childReal, real)) continue;
    out.push(path.relative(real, childReal).split(path.sep).join('/'));
  }
  return out.sort(byCodeUnit);
}

/** A segment of a path with the characters a .gitignore pattern reads escaped, and so its spaces at the end. */
function escapedSegment(segment: string): string {
  const escaped = segment.replace(/[\\*?[\]]/g, '\\$&');
  const kept = withoutTrailing(escaped, ' ');
  return kept + '\\ '.repeat(escaped.length - kept.length);
}

/** A path as an anchored .gitignore pattern for a folder: /a/b c/ with its special characters escaped. */
export function ignorePattern(rel: string): string {
  return `/${rel.split('/').map(escapedSegment).join('/')}/`;
}

/** The text without this module's block. */
function stripBlock(text: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.trim() === IGNORE_START);
  if (start < 0) return text;
  let end = lines.findIndex((l, i) => i > start && l.trim() === IGNORE_END);
  if (end < 0) end = lines.length - 1;
  return [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n').replace(/\n{3,}/g, '\n\n');
}

/** The file's text with the block that leaves `inside` out, or without one when nothing is left out. */
function withBlock({ text, into }: FileText, inside: string[]): string {
  const rest = stripBlock(text);
  if (!inside.length) return rest;
  const block = into([IGNORE_START, ...inside.map(ignorePattern), IGNORE_END].join('\n'));
  const kept = rest.trimEnd();
  const before = kept ? `${kept}\n\n` : '';
  return `${before}${block}\n`;
}

function isDirectory(dir: string): boolean {
  try {
    return fs.lstatSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** What a folder's block leaves out. */
function leftOut(folderPath: string, known: Map<string, FolderEntry> | undefined): string[] {
  const inside = foldersToLeaveOut(folderPath, known);
  // The backup of a project's plan files (plan-migration.ts) is not code of the
  // project: it stays out of its graph through the same block.
  if (isDirectory(path.join(folderPath, PLAN_BACKUP_DIR)) && !inside.includes(PLAN_BACKUP_DIR)) inside.push(PLAN_BACKUP_DIR);
  return inside.sort(byCodeUnit);
}

function statOf(file: string): Stats | null {
  try {
    return fs.lstatSync(file);
  } catch {
    return null;
  }
}

/** The text of the .cbmignore, empty when there is none; null when it cannot be read. */
function textIn(file: string, stat: Stats | null): FileText | null {
  if (!stat) return fileText(Buffer.alloc(0));
  try {
    return fileText(fs.readFileSync(file));
  } catch {
    return null;
  }
}

/** The overlap of a block that cannot be written, or none when nothing is left out. */
function noteIssue(folderPath: string, reason: string, inside: string[]): void {
  if (inside.length) memory.exclusionIssues.set(folderPath, { reason, inside });
  else memory.exclusionIssues.delete(folderPath);
}

async function isTracked(folderPath: string, isRepo: boolean): Promise<boolean> {
  if (isRepo && (await deps.runGit(folderPath, ['ls-files', '--error-unmatch', '--', IGNORE_FILE])) != null) return true;
  return hgTracks(folderPath, IGNORE_FILE);
}

/** A new .cbmignore stays out of the repository's changes: info/exclude, unless git ignores it already. */
async function keepOutOfGit(repo: string): Promise<void> {
  if ((await deps.runGit(repo, ['check-ignore', '-q', '--', IGNORE_FILE])) != null) return;
  const rel = ((await deps.runGit(repo, ['rev-parse', '--git-path', 'info/exclude'])) || '').trim();
  if (!rel) return;
  const exclude = path.resolve(repo, rel);
  let text = '';
  try {
    text = fs.readFileSync(exclude, 'utf8');
  } catch {
    // No exclude file yet: it is made below.
  }
  if (text.split('\n').some((l) => l.trim() === `/${IGNORE_FILE}` || l.trim() === IGNORE_FILE)) return;
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  fs.appendFileSync(exclude, `${text && !text.endsWith('\n') ? '\n' : ''}# codebase-memory-mcp rules, kept by Axiboard\n/${IGNORE_FILE}\n`);
}

async function writeBlock(folderPath: string, next: Buffer, { isNew, isRepo }: { isNew: boolean; isRepo: boolean }): Promise<void> {
  const file = path.join(folderPath, IGNORE_FILE);
  if (!next.toString('latin1').trim()) fs.rmSync(file, { force: true });
  else fs.writeFileSync(file, next);
  if (isNew) await Promise.all([isRepo ? keepOutOfGit(folderPath) : null, keepOutOfHg(folderPath, IGNORE_FILE)]).catch(() => {});
}

/**
 * Keep the block of a folder's .cbmignore that leaves out the folders inside
 * it with a graph of their own. The block is the file's last lines (a rule of
 * the user's after it could not take a folder back), and goes when nothing is
 * left out. A .cbmignore that is a link, or that the repository tracks (the
 * team's rules), is not written: the overlap is reported instead (exclusionIssues).
 * A .cbmignore this module creates in a repository is kept out of git through
 * info/exclude. Resolves { changed }.
 */
export async function reconcileFolder(folderPath: string, known?: Map<string, FolderEntry>): Promise<{ changed: boolean }> {
  const inside = leftOut(folderPath, known);
  const file = path.join(folderPath, IGNORE_FILE);
  const stat = statOf(file);
  if (stat?.isSymbolicLink()) {
    noteIssue(folderPath, 'link', inside);
    return { changed: false };
  }
  const read = textIn(file, stat);
  if (read === null) return { changed: false };
  const next = withBlock(read, inside);
  if (next === read.text) {
    memory.exclusionIssues.delete(folderPath);
    return { changed: false };
  }
  const isRepo = fs.existsSync(path.join(folderPath, '.git'));
  if (stat && (await isTracked(folderPath, isRepo))) {
    noteIssue(folderPath, 'tracked', inside);
    return { changed: false };
  }
  await writeBlock(folderPath, read.bytes(next), { isNew: !stat, isRepo });
  memory.exclusionIssues.delete(folderPath);
  return { changed: true };
}

function heldPair({ a, ra }: { a: string; ra: string }, { b, rb }: { b: string; rb: string }) {
  if (isInsidePath(rb, ra)) return { outer: a, inner: rb, around: ra };
  if (isInsidePath(ra, rb)) return { outer: b, inner: ra, around: rb };
  return null;
}

/** Two folders of the tab where one holds the other, and the graph around could not leave the inner one out. */
export function overlapping(a: string, b: string): boolean {
  const held = heldPair({ a, ra: realOrResolved(a) }, { b, rb: realOrResolved(b) });
  if (!held) return false;
  const issue = memory.exclusionIssues.get(held.outer);
  if (!issue) return false;
  return issue.inside.includes(path.relative(held.around, held.inner).split(path.sep).join('/'));
}
