// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of an agent's folder, or a subagent's file, read from the disk: never through a link, never larger than
// what an agent may hold, and only the names a package has. What they say is checked in agent-package-parse.ts.

import fs from 'node:fs';
import path from 'node:path';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_FILE_MAX, AGENT_SKILL_FILES_MAX, isAgentSkillName } from '../../../shared/src/agent-knowledge';
import { AGENT_INSTRUCTIONS_MAX } from '../../../shared/src/agent-profile';
import { SUBAGENT_MOST_BYTES } from '../../../shared/src/agents-learn-package';
import { Refusal } from '../session-control-messages';
import { isSkillPath, type SkillText } from './skill-files';

/** The largest files in bytes: a character takes four of them at most. */
export const MOST_BYTES = {
  'agent.json': 500_000,
  'INSTRUCTIONS.md': AGENT_INSTRUCTIONS_MAX * 4,
  // To read, in a complete export: it says what memory.json does, and must not stop the import of an agent that knows a lot.
  'memory.md': 10_000_000,
  skill: AGENT_SKILL_BODY_MAX * 4 + 8000,
  skillFile: AGENT_SKILL_FILE_MAX * 4,
  'history.json': 6_000_000,
  'memory.json': 10_000_000,
  'waiting-skills.json': 20_000_000,
  subagent: SUBAGENT_MOST_BYTES,
} as const;
const MOST_SKILLS = 50;
/** What a file manager leaves in any folder it shows. */
export const IGNORED = '.DS_Store';

export interface PackageFolder {
  manifest: string;
  instructions: string;
  memory: string | null;
  skills: { name: string; text: string; files: SkillText[] }[];
  /** What only a complete export has (agent-package-whole.ts); null when it is not there. */
  history: string | null;
  wholeMemory: string | null;
  waitingSkills: string | null;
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

/** The paths of the files under a skill's folder, its SKILL.md left out. */
function pathsUnder(dir: string, shown: string, under = ''): string[] {
  const found = entriesOf(path.join(dir, under), under ? `${shown}/${under}` : shown).flatMap((entry) => {
    const at = under ? `${under}/${entry.name}` : entry.name;
    return entry.isDirectory() ? pathsUnder(dir, shown, at) : [at];
  });
  // Looked at folder by folder: one that never ends is left at once.
  if (found.length > AGENT_SKILL_FILES_MAX * 2) throw new Refusal(`${shown} has too many files.`);
  return found.filter((at) => at !== 'SKILL.md');
}

/** A file's text, or null when it is not one. */
function textIn(file: string, shown: string): string | null {
  const text = readPlainFile(file, MOST_BYTES.skillFile, shown);
  return text.includes('\0') || text.includes('\uFFFD') ? null : text;
}

/** The files a skill brings; what is no text, or has a name that cannot be used, is not taken and is told. */
function readFilesOf(dir: string, shown: string, ignored: string[]): SkillText[] {
  return pathsUnder(dir, shown).flatMap((at) => {
    const text = isSkillPath(at) ? textIn(path.join(dir, ...at.split('/')), `${shown}/${at}`) : null;
    if (text === null) ignored.push(`${shown}/${at}`);
    return text === null ? [] : [{ path: at, text }];
  });
}

function readSkill(root: string, name: string, ignored: string[]): PackageFolder['skills'][number] {
  const shown = `skills/${name}`;
  if (!isAgentSkillName(name)) throw new Refusal(`"${shown}" is not the name of a skill: lower case letters, digits and dashes.`);
  const dir = path.join(root, 'skills', name);
  const files = readFilesOf(dir, shown, ignored);
  return { name, text: readPlainFile(path.join(dir, 'SKILL.md'), MOST_BYTES.skill, `${shown}/SKILL.md`), files };
}

function readSkills(root: string, ignored: string[]): PackageFolder['skills'] {
  const folders = entriesOf(path.join(root, 'skills'), 'skills').filter((entry) => {
    if (!entry.isDirectory()) ignored.push(`skills/${entry.name}`);
    return entry.isDirectory();
  });
  if (folders.length > MOST_SKILLS) throw new Refusal(`The folder has more than ${MOST_SKILLS} skills.`);
  return folders.map((entry) => readSkill(root, entry.name, ignored));
}

/** What a package has in its folder; the notice is for who reads it. */
const NAMES: readonly string[] = ['agent.json', 'INSTRUCTIONS.md', 'memory.md', 'skills', 'history.json', 'memory.json', 'waiting-skills.json', 'NOTICE.txt'];
type Read = 'agent.json' | 'INSTRUCTIONS.md' | 'memory.md' | 'history.json' | 'memory.json' | 'waiting-skills.json';

export function readPackageFolder(root: string): PackageFolder {
  const names = new Set<string>();
  const ignored: string[] = [];
  for (const entry of entriesOf(root, 'The chosen folder')) {
    if (NAMES.includes(entry.name)) names.add(entry.name);
    else ignored.push(entry.name);
  }
  if (!names.has('agent.json')) throw new Refusal('This folder has no agent.json: it is not an exported agent.');
  const read = (name: Read): string => readPlainFile(path.join(root, name), MOST_BYTES[name], name);
  const readIf = (name: Read): string | null => (names.has(name) ? read(name) : null);
  return {
    manifest: read('agent.json'),
    instructions: readIf('INSTRUCTIONS.md') ?? '',
    memory: readIf('memory.md'),
    history: readIf('history.json'),
    wholeMemory: readIf('memory.json'),
    waitingSkills: readIf('waiting-skills.json'),
    skills: names.has('skills') ? readSkills(root, ignored) : [],
    ignored,
  };
}
