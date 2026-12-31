// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skills on the computer an agent can copy: those of a project's folders and of the user, as the command catalog
// finds them. Only the SKILL.md is read, never through a link, and no larger than a skill may be. Only what was listed
// can be copied.

import fs from 'node:fs';
import path from 'node:path';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX, type AgentImportableSkill } from '../../../shared/src/agent-knowledge';
import { describe, readFrontmatter } from '../claude-local-commands';
import { Refusal } from '../session-control-messages';
import { readSkillWords, type SkillWords } from './agent-skills';
import { maskSecrets, oneLine } from './knowledge-text';
import { checkSkill } from './skill-check';

/** Room for the frontmatter beside the longest text, in bytes of UTF-8. */
const MOST_BYTES = AGENT_SKILL_BODY_MAX * 4;

/** What a scan of the command catalog gives of an entry, as far as it is read here. */
export interface CatalogSkill {
  kind: string;
  source: string;
  origin?: string | undefined;
  file?: string | undefined;
}

export interface ImportDeps {
  /** The command catalog's entries for a session in `folder`, or for the user alone without one. */
  scan(folder: string | null): readonly CatalogSkill[];
  /** A project's own folder and its attached ones; none when there is no such project. */
  foldersOf(projectId: string): readonly string[];
}

/** A regular file in a folder that is one, neither of them a link. */
function isPlain(file: string): boolean {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && stat.size <= MOST_BYTES && fs.lstatSync(path.dirname(file)).isDirectory();
  } catch {
    return false;
  }
}

/** A folder's name as a skill's. */
const nameOf = (folder: string): string =>
  folder
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .join('-')
    .slice(0, AGENT_SKILL_NAME_MAX)
    .split('-')
    .filter(Boolean)
    .join('-');

/** The words of a SKILL.md as a skill takes them; null when they cannot be one. */
function wordsOf(file: string): SkillWords | null {
  if (!isPlain(file)) return null;
  // A file that cannot be read, or that is refused, is not offered: the others still are.
  try {
    const { data, body } = readFrontmatter(fs.readFileSync(file, 'utf8'), { lenient: true });
    const description = oneLine(maskSecrets(describe(data, body))).slice(0, AGENT_SKILL_DESCRIPTION_MAX);
    return readSkillWords({ name: nameOf(path.basename(path.dirname(file))), description, body: maskSecrets(body.trim()) });
  } catch {
    return null;
  }
}

/** The entry of the catalog as a skill that can be copied: a SKILL.md of the user or of a project. */
function importable({ kind, source, origin, file }: CatalogSkill): AgentImportableSkill | null {
  if (kind !== 'skill' || (source !== 'user' && source !== 'project') || !file || path.basename(file) !== 'SKILL.md') return null;
  const words = wordsOf(file);
  return words && { path: file, name: words.name, description: words.description, source: origin ?? source, warnings: checkSkill(words.description, words.body) };
}

export class SkillImports {
  readonly #deps: ImportDeps;
  /** What the last lists showed, by path: the source of each. */
  readonly #listed = new Map<string, string>();

  constructor(deps: ImportDeps) {
    this.#deps = deps;
  }

  list(projectId: string | null): AgentImportableSkill[] {
    const folders = projectId === null ? [] : this.#deps.foldersOf(projectId);
    const found = new Map<string, AgentImportableSkill>();
    for (const folder of folders.length ? folders : [null]) {
      for (const entry of this.#deps.scan(folder)) {
        const one = found.has(entry.file ?? '') ? null : importable(entry);
        if (one) found.set(one.path, one);
      }
    }
    for (const { path: file, source } of found.values()) this.#listed.set(file, source);
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The words of what was listed, read again. */
  read(file: unknown): { words: SkillWords; source: string } {
    const source = typeof file === 'string' ? this.#listed.get(file) : undefined;
    const words = typeof file === 'string' && source !== undefined ? wordsOf(file) : null;
    if (source === undefined || !words) throw new Refusal('This skill cannot be copied any more. Open the list again.');
    return { words, source };
  }
}
