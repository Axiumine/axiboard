// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude Code's subagents as agents: a .md file with a frontmatter (name, description, tools, model) and its
// instructions. Those of the folders of a project are listed (.claude/agents); tools and permissions are not taken.

import fs from 'node:fs';
import path from 'node:path';
import { AGENT_ROLE_MAX } from '../../../shared/src/agent-profile';
import type { AgentImportableSubagent } from '../../common/ipc/agents-package-api';
import { describe, readFrontmatter } from '../claude-local-commands';
import { Refusal } from '../session-control-messages';
import { cleaned, runsWith, setting, type ImportPlan, type Runners } from './agent-package-plan';
import { MOST_BYTES, readPlainFile } from './agent-package-read';
import { oneLine } from './knowledge-text';

const MOST_LISTED = 200;
/** What a subagent may say that an agent does not take from a file. */
const NOT_TAKEN = ['tools', 'disallowedTools', 'permissionMode', 'mcpServers', 'hooks', 'skills', 'memory'];

/** The name, role and instructions of a subagent's text; a file with neither a name nor a description is not one. */
export function parseSubagent(text: string, fileName: string, runners: Runners): ImportPlan {
  const { data, body } = readFrontmatter(text, { lenient: true });
  if (typeof data.name !== 'string' && typeof data.description !== 'string') throw new Refusal('This is not a subagent file: it has no name and no description.');
  const notes: string[] = [];
  const left = NOT_TAKEN.filter((key) => data[key] !== undefined);
  if (left.length) notes.push(`Not imported: ${left.join(', ')}. Tools and permissions are not taken from a file.`);
  const written = typeof data.model === 'string' && data.model.trim() !== 'inherit' ? oneLine(data.model) : '';
  const runs = runsWith({ cli: 'claude', model: written, effort: '' }, runners);
  notes.push(...runs.notes);
  return {
    draft: {
      name: setting('name', cleaned('the name', oneLine(typeof data.name === 'string' ? data.name : path.basename(fileName, '.md')), notes)),
      role: setting('role', cleaned('the description', oneLine(describe(data, body)), notes).slice(0, AGENT_ROLE_MAX)),
      instructions: setting('instructions', cleaned('the instructions', body.trim(), notes)),
      ...{ cli: runs.cli, model: runs.model, effort: runs.effort },
    },
    ...{ actions: [], skills: [], memory: [], whole: null, textsFrom: null },
    notes,
  };
}

function mustBeMarkdown(file: string): void {
  if (!file.toLowerCase().endsWith('.md')) throw new Refusal('A subagent is a .md file.');
}

/** A subagent whose text a paired device sends, with the limits of a file of the computer. */
export function readSubagentText(name: string, text: string, runners: Runners): ImportPlan {
  mustBeMarkdown(name);
  if (Buffer.byteLength(text, 'utf8') > MOST_BYTES.subagent) throw new Refusal(`${name} is too large.`);
  return parseSubagent(text, name, runners);
}

export function readSubagent(file: string, runners: Runners): ImportPlan {
  mustBeMarkdown(file);
  return parseSubagent(readPlainFile(file, MOST_BYTES.subagent, path.basename(file)), path.basename(file), runners);
}

const isFolder = (dir: string): boolean => fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;

/** The .md files of `dir` and of its folders one level down, without links. */
function filesIn(dir: string, isDeeper = true): string[] {
  if (!isFolder(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return isDeeper ? filesIn(file, false) : [];
    return entry.isFile() && entry.name.endsWith('.md') ? [file] : [];
  });
}

/** What the list says of a file; null when it is not a subagent. */
function listed(file: string, source: string): AgentImportableSubagent | null {
  try {
    const { data, body } = readFrontmatter(readPlainFile(file, MOST_BYTES.subagent, file), { lenient: true });
    if (typeof data.name !== 'string' && typeof data.description !== 'string') return null;
    const name = oneLine(typeof data.name === 'string' ? data.name : path.basename(file, '.md'));
    return { path: file, name, description: oneLine(describe(data, body)), source };
  } catch {
    // One that cannot be read, or is refused, does not take the others off the list.
    return null;
  }
}

/** The subagents of these folders of a project. */
export function listSubagents(folders: readonly string[]): AgentImportableSubagent[] {
  const found = folders.flatMap((folder) => {
    // A link for .claude could lead anywhere: the folder is read only when both are plain ones.
    if (!isFolder(path.join(folder, '.claude'))) return [];
    return filesIn(path.join(folder, '.claude', 'agents')).flatMap((file) => listed(file, path.basename(folder)) ?? []);
  });
  return found.slice(0, MOST_LISTED).sort((a, b) => a.name.localeCompare(b.name));
}
