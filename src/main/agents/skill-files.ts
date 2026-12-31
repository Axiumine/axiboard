// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a skill brings beside its SKILL.md: references to read, scripts to run, its licence. Only text, inside the
// skill's own folder. They are a part of what is approved: their hash goes in the skill's.

import { createHash } from 'node:crypto';
import { AGENT_SKILL_FILE_MAX, AGENT_SKILL_FILES_MAX, AGENT_SKILL_FILES_TEXT_MAX, type AgentSkillFile } from '../../../shared/src/agent-knowledge';
import { fieldsOf, isList } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';

/** One file with its text, by its path in the skill's folder. */
export interface SkillText {
  path: string;
  text: string;
}

const PATH_MAX = 200;
/** The characters of a name that every system takes. */
const NAME = /^[\w .@+()[\]-]+$/;
/** A dot or a space at one end of a name. */
const BAD_END = /^[ .]|[ .]$/;
/** What Windows gives a meaning of its own, whatever comes after it. */
const DEVICE = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;
/** Where Python keeps what it compiles beside a script: no part of a skill, and taken away (materialize.ts). */
export const COMPILED = '__pycache__';

/** Whether a file may be put there: under the skill's folder, and never in the place of its SKILL.md. */
export function isSkillPath(path: string): boolean {
  if (path.length > PATH_MAX || path.toLowerCase().split('/')[0] === 'skill.md') return false;
  return path.split('/').every((name) => NAME.test(name) && !BAD_END.test(name) && !DEVICE.test(name) && name !== COMPILED);
}

function fileOf(value: unknown): SkillText {
  const { path, text } = fieldsOf(value);
  if (typeof path !== 'string' || !isSkillPath(path)) throw new Refusal('A file of a skill has a path that cannot be used.');
  if (typeof text !== 'string' || text.includes('\0')) throw new Refusal(`The file ${path} is not a text.`);
  if (text.length > AGENT_SKILL_FILE_MAX) throw new Refusal(`The file ${path} is too long: ${AGENT_SKILL_FILE_MAX} characters at most.`);
  return { path, text };
}

/** Whether every file and folder of these paths has one spelling and is one thing, also where case does not count. */
function isOneTree(paths: readonly string[]): boolean {
  const seen = new Map<string, string>();
  return paths.every((path) =>
    path.split('/').every((_name, at, names) => {
      const upTo = names.slice(0, at + 1).join('/');
      const entry = `${at === names.length - 1 ? 'file' : 'folder'} ${upTo}`;
      const before = seen.get(upTo.toLowerCase()) ?? entry;
      seen.set(upTo.toLowerCase(), entry);
      return before === entry;
    }),
  );
}

/** The files of a skill as they are kept: checked, each path once whatever its case, in the order of their paths. */
export function readSkillFiles(value: unknown): SkillText[] {
  if (value === undefined) return [];
  if (!isList(value) || value.length > AGENT_SKILL_FILES_MAX) throw new Refusal(`A skill brings ${AGENT_SKILL_FILES_MAX} files at most.`);
  const files = value.map(fileOf);
  if (new Set(files.map(({ path }) => path.toLowerCase())).size < files.length) throw new Refusal('Two files of a skill have the same path.');
  if (!isOneTree(files.map(({ path }) => path))) throw new Refusal('The paths of the files of a skill cannot be on one disk: a name is both a file and a folder, or is written in two ways.');
  if (files.reduce((sum, { text }) => sum + text.length, 0) > AGENT_SKILL_FILES_TEXT_MAX) throw new Refusal(`The files of a skill are too long: ${AGENT_SKILL_FILES_TEXT_MAX} characters at most.`);
  return files.toSorted((a, b) => (a.path < b.path ? -1 : 1));
}

/** '' with no file, so that a skill without any keeps the hash it was approved with. */
export const filesHashOf = (files: readonly SkillText[]): string =>
  files.length
    ? createHash('sha256')
        .update(JSON.stringify(files.map(({ path, text }) => [path, text])))
        .digest('hex')
    : '';

/** The files as the lists show them. */
export const shownFiles = (files: readonly SkillText[]): AgentSkillFile[] => files.map(({ path, text }) => ({ path, size: text.length }));
