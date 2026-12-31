// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of an agent's folder, or a subagent's file, read from the disk: never through a link, never larger than
// what an agent may hold, and only the names a package has. What they say is checked in agent-package-parse.ts.

import fs from 'node:fs';
import path from 'node:path';
import { AGENT_SKILL_BODY_MAX, isAgentSkillName } from '../../../shared/src/agent-knowledge';
import { AGENT_INSTRUCTIONS_MAX } from '../../../shared/src/agent-profile';
import { SUBAGENT_MOST_BYTES } from '../../../shared/src/agents-learn-package';
import { Refusal } from '../session-control-messages';

/** The largest files in bytes: a character takes four of them at most. */
export const MOST_BYTES = {
  'agent.json': 500_000,
  'INSTRUCTIONS.md': AGENT_INSTRUCTIONS_MAX * 4,
  'memory.md': 100_000,
  skill: AGENT_SKILL_BODY_MAX * 4 + 8000,
  subagent: SUBAGENT_MOST_BYTES,
} as const;
const MOST_SKILLS = 50;
/** What a file manager leaves in any folder it shows. */
const IGNORED = '.DS_Store';

export interface PackageFolder {
  manifest: string;
  instructions: string;
  memory: string | null;
  skills: { name: string; text: string }[];
  /** What is in the folder and is not read. */
  ignored: string[];
}

/** The text of a plain file of `most` bytes at most. */
export function readPlainFile(file: string, most: number, shown: string): string {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) throw new Refusal(`${shown} is missing.`);
  if (stat.isSymbolicLink()) throw new Refusal(`${shown} is a link: a link is not followed.`);
  if (!stat.isFile()) throw new Refusal(`${shown} is not a file.`);
  if (stat.size > most) throw new Refusal(`${shown} is too large.`);
  return fs.readFileSync(file, 'utf8');
}

/** The entries of a folder, without what a file manager leaves; a link among them stops the import. */
function entriesOf(dir: string, shown: string): fs.Dirent[] {
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat?.isDirectory()) throw new Refusal(`${shown} is not a folder, or is a link.`);
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.name !== IGNORED);
  const link = entries.find((entry) => entry.isSymbolicLink());
  if (link) throw new Refusal(`${shown} has a link (${link.name}): a link is not followed.`);
  return entries;
}

function readSkill(root: string, name: string, ignored: string[]): { name: string; text: string } {
  const shown = `skills/${name}`;
  if (!isAgentSkillName(name)) throw new Refusal(`"${shown}" is not the name of a skill: lower case letters, digits and dashes.`);
  const dir = path.join(root, 'skills', name);
  for (const entry of entriesOf(dir, shown)) if (entry.name !== 'SKILL.md') ignored.push(`${shown}/${entry.name}`);
  return { name, text: readPlainFile(path.join(dir, 'SKILL.md'), MOST_BYTES.skill, `${shown}/SKILL.md`) };
}

function readSkills(root: string, ignored: string[]): PackageFolder['skills'] {
  const folders = entriesOf(path.join(root, 'skills'), 'skills').filter((entry) => {
    if (!entry.isDirectory()) ignored.push(`skills/${entry.name}`);
    return entry.isDirectory();
  });
  if (folders.length > MOST_SKILLS) throw new Refusal(`The folder has more than ${MOST_SKILLS} skills.`);
  return folders.map((entry) => readSkill(root, entry.name, ignored));
}

export function readPackageFolder(root: string): PackageFolder {
  const names = new Set<string>();
  const ignored: string[] = [];
  for (const entry of entriesOf(root, 'The chosen folder')) {
    if (['agent.json', 'INSTRUCTIONS.md', 'memory.md', 'skills'].includes(entry.name)) names.add(entry.name);
    else ignored.push(entry.name);
  }
  if (!names.has('agent.json')) throw new Refusal('This folder has no agent.json: it is not an exported agent.');
  const read = (name: 'agent.json' | 'INSTRUCTIONS.md' | 'memory.md'): string => readPlainFile(path.join(root, name), MOST_BYTES[name], name);
  return {
    manifest: read('agent.json'),
    instructions: names.has('INSTRUCTIONS.md') ? read('INSTRUCTIONS.md') : '',
    memory: names.has('memory.md') ? read('memory.md') : null,
    skills: names.has('skills') ? readSkills(root, ignored) : [],
    ignored,
  };
}
