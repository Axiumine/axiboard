// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Move to the repository…": an entry of the memory written in the CLAUDE.md or AGENTS.md of one of its folders, so that
// everyone who works there has it. The user sees the change first; the file is written only on their yes, when it still
// reads as they saw it, and then the private entry goes.

import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentMemory } from '../../../shared/src/agent-knowledge';
import { Refusal } from '../session-control-messages';
import { NOT_UTF8 } from '../text-bytes';
import type { AgentMemoryBook } from './agent-memory';
import { MOST_READ } from './references';

const FILES = ['CLAUDE.md', 'AGENTS.md'];
const HEADING = '## Notes';

export interface MemoryMoveDeps {
  memories: Pick<AgentMemoryBook, 'get' | 'remove'>;
  foldersOf(projectId: string): readonly string[];
  repositoryFolders(key: string): string[];
  projectIds(): string[];
}

export interface MoveTarget {
  file: string;
  /** `<folder>/CLAUDE.md`. */
  label: string;
}

export interface MovePreview {
  targets: MoveTarget[];
  file: string;
  before: string;
  after: string;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The mark of the fence a line is, and what follows it; two empty texts for another line. */
function fenceOf(line: string): { mark: string; rest: string } {
  const [found = '', mark = ''] = FENCE.exec(line) ?? [];
  return { mark, rest: line.slice(found.length).trim() };
}

/** The mark of the fence a line opens, or ''. Backticks further on make it code in the line, not a fence. */
function opened(line: string): string {
  const { mark, rest } = fenceOf(line);
  return mark.startsWith('`') && rest.includes('`') ? '' : mark;
}

/** Whether `line` closes the fence that `mark` opened. */
function closes(line: string, mark: string): boolean {
  const fence = fenceOf(line);
  return fence.mark.startsWith(mark) && !fence.rest;
}

/**
 * Which lines are Markdown, not a fence or the code in one: a '#' there is no title. `open` is where a fence that is
 * never closed starts, else the number of lines.
 */
function proseOf(lines: readonly string[]): { isProse: boolean[]; open: number } {
  let mark = '';
  let open = lines.length;
  const isProse = lines.map((line, index) => {
    if (mark) {
      if (closes(line, mark)) [mark, open] = ['', lines.length];
      return false;
    }
    mark = opened(line);
    if (mark) open = index;
    return !mark;
  });
  return { isProse, open };
}

/** The text with the entry as a line of its notes, added at the end of that section or in a new one. */
export function withNote(before: string, note: string): string {
  const line = `- ${note}`;
  const eol = before.includes('\r\n') ? '\r\n' : '\n';
  const lines = before.trimEnd().split(/\r?\n/);
  const { isProse, open } = proseOf(lines);
  const start = lines.findIndex((one, index) => isProse[index] && one.trim() === HEADING);
  if (start === -1) {
    const above = lines.slice(0, open).join(eol).trimEnd();
    const rest = lines.slice(open);
    return [...(above ? [above, ''] : []), HEADING, '', line, '', ...(rest.length ? [...rest, ''] : [])].join(eol);
  }
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start of a line, two characters repeated at most
  const next = lines.findIndex((one, index) => index > start && isProse[index] && /^#{1,2} |^<!-- /.test(one));
  let end = next === -1 ? open : next;
  while (end > start + 1 && lines[end - 1]?.trim() === '') end -= 1;
  lines.splice(end, 0, ...(end === start + 1 ? ['', line] : [line]));
  return `${lines.join(eol)}${eol}`;
}

function foldersFor(deps: MemoryMoveDeps, { projectId, repository }: AgentMemory): readonly string[] {
  if (projectId !== null) return deps.foldersOf(projectId);
  if (repository !== null) return deps.repositoryFolders(repository);
  return [...new Set(deps.projectIds().flatMap((id) => deps.foldersOf(id)))];
}

/** The files offered: those a folder has, and a CLAUDE.md for a folder with neither. */
function targetsIn(folder: string): MoveTarget[] {
  if (!fs.existsSync(folder)) return [];
  // A link is there even when what it leads to is not.
  const present = FILES.filter((name) => fs.lstatSync(path.join(folder, name), { throwIfNoEntry: false }));
  return (present.length ? present : ['CLAUDE.md']).map((name) => ({ file: path.join(folder, name), label: `${path.basename(folder)}/${name}` }));
}

/** Two folders may have one name: their files are then told apart by the whole path. */
function toldApart(targets: readonly MoveTarget[]): MoveTarget[] {
  return targets.map((one) => (targets.some((other) => other.file !== one.file && other.label === one.label) ? { file: one.file, label: one.file } : one));
}

function entryOf(deps: MemoryMoveDeps, id: string): AgentMemory {
  const entry = deps.memories.get(id);
  if (entry.state !== 'active') throw new Refusal('Accept this memory before you move it.');
  return entry;
}

/** Where a link leads; a link to nothing is refused. */
function targetOfLink(file: string): string {
  try {
    return fs.realpathSync(file);
  } catch {
    throw new Refusal('This file is a link to a file that is not there.');
  }
}

/**
 * The path that is read and written for `file`: what a link leads to, when that stays in its folder. A link that leads
 * out of it or nowhere, and what is not a file, are refused.
 */
function placeOf(file: string): { real: string; isNew: boolean } {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return { real: file, isNew: true };
  const real = stat.isSymbolicLink() ? targetOfLink(file) : fs.realpathSync(file);
  const folder = fs.realpathSync(path.dirname(file));
  if (!real.startsWith(`${folder}${path.sep}`)) throw new Refusal('This file is a link to a file outside its folder.');
  if (!fs.statSync(real).isFile()) throw new Refusal('This is not a file.');
  return { real, isNew: false };
}

function isWritable({ file }: MoveTarget): boolean {
  try {
    placeOf(file);
    return true;
  } catch (err) {
    if (err instanceof Refusal) return false;
    throw err;
  }
}

/** The text of a file, '' for one to be made. */
function textOfFile(file: string): string {
  const { real, isNew } = placeOf(file);
  if (isNew) return '';
  if (fs.statSync(real).size > MOST_READ) throw new Refusal('This file is too long to change here.');
  const bytes = fs.readFileSync(real);
  if (!isUtf8(bytes)) throw new Refusal(NOT_UTF8);
  return bytes.toString('utf8');
}

export function movePreview(deps: MemoryMoveDeps, id: string, wanted: string | null): MovePreview {
  const entry = entryOf(deps, id);
  const targets = toldApart(foldersFor(deps, entry).flatMap(targetsIn));
  // With none that can be written, the first one says why.
  const target = wanted === null ? (targets.find(isWritable) ?? targets[0]) : targets.find((one) => one.file === wanted);
  if (!target) throw new Refusal('There is no folder to write this memory in.');
  const before = textOfFile(target.file);
  return { targets, file: target.file, before, after: withNote(before, entry.text) };
}

/** Writes what the user saw, then takes the private entry away. */
export function moveMemory(deps: MemoryMoveDeps, id: string, file: string, seen: string): AgentMemory {
  const { before, after } = movePreview(deps, id, file);
  if (before !== seen) throw new Refusal('The file changed since you saw the change. Look at it again.');
  const { real, isNew } = placeOf(file);
  // 'wx': a file that was to be made is never written over, and a link put there since is not followed.
  fs.writeFileSync(real, after, { encoding: 'utf8', flag: isNew ? 'wx' : 'w' });
  return deps.memories.remove(id);
}
