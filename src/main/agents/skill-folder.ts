// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files beside a SKILL.md on this computer, for a copy of the skill: the texts that can come with it, and the paths
// of what cannot (a link, a picture, a name no other system takes, what is over the limits). Nothing is followed.

import fs from 'node:fs';
import path from 'node:path';
import { AGENT_SKILL_FILE_MAX, AGENT_SKILL_FILES_MAX, AGENT_SKILL_FILES_TEXT_MAX } from '../../../shared/src/agent-knowledge';
import { isSkillPath, type SkillText } from './skill-files';

/** What a tool leaves or installs in a folder: no part of a skill, and not worth a word. */
const LEFTOVERS = new Set(['node_modules', '__pycache__']);
/** A folder with more than this is not one of a skill. */
const MOST_LOOKED_AT = 500;

export interface SkillFolderTexts {
  files: SkillText[];
  leftOut: string[];
}

/** The entries under `dir`, the nearest first; a folder is one that ends with '/'. */
function entriesUnder(dir: string): string[] {
  const found: string[] = [];
  const folders = [''];
  // The loop goes on over what it adds.
  for (const under of folders) {
    const entries = fs.readdirSync(path.join(dir, under), { withFileTypes: true }).filter(({ name }) => !name.startsWith('.') && !LEFTOVERS.has(name));
    for (const entry of entries.toSorted((a, b) => Number(a.name > b.name) - Number(a.name < b.name))) {
      if (entry.isDirectory()) folders.push(`${under}${entry.name}/`);
      else found.push(`${under}${entry.name}`);
    }
    if (found.length + folders.length > MOST_LOOKED_AT) break;
  }
  return found.filter((at) => at !== 'SKILL.md');
}

/** The text of a plain file that can come, or null. */
function textOf(dir: string, at: string): string | null {
  const file = path.join(dir, at);
  const stat = fs.lstatSync(file);
  if (!isSkillPath(at) || !stat.isFile() || stat.size > AGENT_SKILL_FILE_MAX * 4) return null;
  const text = fs.readFileSync(file, 'utf8');
  return text.length > AGENT_SKILL_FILE_MAX || text.includes('\0') || text.includes('\uFFFD') ? null : text;
}

export function readSkillFolder(dir: string): SkillFolderTexts {
  const files: SkillText[] = [];
  const leftOut: string[] = [];
  let left = AGENT_SKILL_FILES_TEXT_MAX;
  for (const at of entriesUnder(dir)) {
    const text = files.length < AGENT_SKILL_FILES_MAX ? textOf(dir, at) : null;
    if (text === null || text.length > left) leftOut.push(at);
    else {
      files.push({ path: at, text });
      left -= text.length;
    }
  }
  return { files, leftOut };
}
