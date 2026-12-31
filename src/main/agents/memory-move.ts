// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Move to the repository…": an entry of the memory written in the CLAUDE.md or AGENTS.md of one of its folders, so that
// everyone who works there has it. The user sees the change first; the file is written only on their yes, when it still
// reads as they saw it, and then the private entry goes.

import fs from 'node:fs';
import path from 'node:path';
import type { AgentMemory } from '../../../shared/src/agent-knowledge';
import { Refusal } from '../session-control-messages';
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

/** The text with the entry as a line of its notes, added at the end of that section or in a new one. */
export function withNote(before: string, note: string): string {
  const line = `- ${note}`;
  const lines = before.trimEnd().split('\n');
  const start = lines.findIndex((one) => one.trim() === HEADING);
  if (start === -1) {
    const above = before.trim() ? [...lines, ''] : [];
    return [...above, HEADING, '', line, ''].join('\n');
  }
  const next = lines.findIndex((one, index) => index > start && /^#{1,2} |^<!-- /.test(one));
  let end = next === -1 ? lines.length : next;
  while (end > start + 1 && lines[end - 1]?.trim() === '') end -= 1;
  lines.splice(end, 0, ...(end === start + 1 ? ['', line] : [line]));
  return `${lines.join('\n')}\n`;
}

function foldersFor(deps: MemoryMoveDeps, { projectId, repository }: AgentMemory): readonly string[] {
  if (projectId !== null) return deps.foldersOf(projectId);
  if (repository !== null) return deps.repositoryFolders(repository);
  return [...new Set(deps.projectIds().flatMap((id) => deps.foldersOf(id)))];
}

/** The files offered: those a folder has, and a CLAUDE.md for a folder with neither. */
function targetsIn(folder: string): MoveTarget[] {
  if (!fs.existsSync(folder)) return [];
  const present = FILES.filter((name) => fs.existsSync(path.join(folder, name)));
  return (present.length ? present : ['CLAUDE.md']).map((name) => ({ file: path.join(folder, name), label: `${path.basename(folder)}/${name}` }));
}

function entryOf(deps: MemoryMoveDeps, id: string): AgentMemory {
  const entry = deps.memories.get(id);
  if (entry.state !== 'active') throw new Refusal('Accept this memory before you move it.');
  return entry;
}

/** The text of a file, '' for one to be made. A link that leads out of its folder is not followed. */
function textOfFile(file: string): string {
  if (!fs.existsSync(file)) return '';
  const real = fs.realpathSync(file);
  const folder = fs.realpathSync(path.dirname(file));
  if (!real.startsWith(`${folder}${path.sep}`)) throw new Refusal('This file is a link to a file outside its folder.');
  if (fs.statSync(real).size > MOST_READ) throw new Refusal('This file is too long to change here.');
  return fs.readFileSync(real, 'utf8');
}

export function movePreview(deps: MemoryMoveDeps, id: string, wanted: string | null): MovePreview {
  const entry = entryOf(deps, id);
  const targets = foldersFor(deps, entry).flatMap(targetsIn);
  const target = wanted === null ? targets[0] : targets.find((one) => one.file === wanted);
  if (!target) throw new Refusal('There is no folder to write this memory in.');
  const before = textOfFile(target.file);
  return { targets, file: target.file, before, after: withNote(before, entry.text) };
}

/** Writes what the user saw, then takes the private entry away. */
export function moveMemory(deps: MemoryMoveDeps, id: string, file: string, seen: string): AgentMemory {
  const { before, after } = movePreview(deps, id, file);
  if (before !== seen) throw new Refusal('The file changed since you saw the change. Look at it again.');
  fs.writeFileSync(file, after, 'utf8');
  return deps.memories.remove(id);
}
