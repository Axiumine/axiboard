// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of a repository a new agent is drafted from: its instruction files and manifests, its latest commits and
// what the code graph says of it. Only these names are read, never a file of variables, and never through a link.
// The block Axiboard keeps in a file of instructions and the folders of this computer are not sent.

import fs from 'node:fs/promises';
import path from 'node:path';
import { maskForPackage, type KnownFolder } from './agent-package-mask';
import { maskSecrets } from './ask-prompt';
import { cut, type Masked } from './learn-text';
import type { LearnDeps } from './learn-types';

const FILES = ['CLAUDE.md', 'AGENTS.md', 'README.md', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'Makefile'];
const FOLDERS_MOST = 4;
const PART_MAX = 8000;
const ALL_MAX = 50_000;
/** A larger file is not read at all. */
const FILE_BYTES = 512 * 1024;

const MANAGED = /<!-- axiboard:managed -->[\s\S]*?<!-- \/axiboard:managed -->\r?\n?/g;

interface RepoPart {
  /** How an answer names it as its source. */
  name: string;
  text: string;
}

async function textOfFile(file: string): Promise<string> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > FILE_BYTES) return '';
    return await fs.readFile(file, 'utf8');
  } catch {
    return '';
  }
}

async function partsOf(deps: LearnDeps, projectId: string, folder: string): Promise<RepoPart[]> {
  const base = path.basename(folder);
  const files = await Promise.all(FILES.map(async (file) => ({ name: `${base}/${file}`, text: await textOfFile(path.join(folder, file)) })));
  // A folder may have no history and no graph: it is drafted from what it has.
  const history = await deps.history(folder).catch(() => '');
  const graph = await deps.graph(projectId, folder).catch(() => '');
  return [...files, { name: `${base}/git history`, text: history }, { name: `${base}/code graph`, text: graph }];
}

/** The parts that say something, without Axiboard's own block, each text once: a file often repeats another. */
function ownParts(all: readonly RepoPart[]): RepoPart[] {
  const seen = new Set<string>();
  return all.flatMap(({ name, text }) => {
    const own = text.replace(MANAGED, '').trim();
    if (!own || seen.has(own)) return [];
    seen.add(own);
    return [{ name, text: own }];
  });
}

/** The parts, masked, within what a question holds; the files of every folder come first. */
export async function repositoryParts(deps: LearnDeps, projectId: string, folders: readonly string[]): Promise<{ parts: RepoPart[]; masked: number }> {
  const all: RepoPart[] = [];
  for (const folder of folders.slice(0, FOLDERS_MOST)) all.push(...(await partsOf(deps, projectId, folder)));
  const known: KnownFolder[] = folders.map((folder) => ({ path: folder, as: path.basename(folder) }));
  const parts: RepoPart[] = [];
  let masked = 0;
  let left = ALL_MAX;
  for (const part of ownParts(all).toSorted((a, b) => Number(isExtra(a)) - Number(isExtra(b)))) {
    if (left < PART_MAX / 8) break;
    const safe: Masked = maskSecrets(part.text);
    const text = cut(maskForPackage(safe.text, known).text, Math.min(PART_MAX, left));
    left -= text.length;
    masked += safe.masked;
    parts.push({ name: part.name, text });
  }
  return { parts, masked };
}

const isExtra = ({ name }: RepoPart): boolean => name.endsWith('/git history') || name.endsWith('/code graph');
