// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories inside a folder of the Node Knowledge tab (knowledge.ts): submodules, clones and checkouts
// of others, and in which graph their code is.

import fs from 'node:fs';
import type { Dirent } from 'node:fs';
import path from 'node:path';
import { present } from '../common/unknown-values';
import { deps, memory } from './knowledge-state';
import { settingsFor } from './knowledge-settings';
import { allKnowledgeFolders, isInsidePath, projectsWithFolder, realOrResolved, requireFolder } from './knowledge-folders';
import { briefChanged } from './knowledge-agents';
import { textOf, withoutTrailing } from './knowledge-text';
import type { CoverageAnswer, CoverageScope, FolderEntry, ModuleEntry, ModuleHit, ModulesResult } from './knowledge-types';

// Repositories looked for inside a folder (modules()): how deep, how many folders read, how many found.
const MODULE_DEPTH = 4;
const MODULE_MAX_DIRS = 5000;
const MODULE_MAX = 100;
const MODULE_SKIP = new Set<string>(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'venv', '__pycache__']);
// check_index_coverage takes at most this many scopes per call.
const SCOPES_MAX = 32;

/** What tells the repositories inside a folder apart from its own. */
interface OwnRepo {
  /** The folder's common git dir, shared by its worktrees; null when it is no repository. */
  ownGit: string | null;
  submodules: Set<string>;
}

function hasGitEntry(dir: string): boolean {
  try {
    fs.lstatSync(path.join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

/** The git dir a .git file points to (a worktree, a submodule's checkout), resolved; null for a .git directory. */
function gitFileTarget(dir: string): string | null {
  const entry = path.join(dir, '.git');
  try {
    if (!fs.lstatSync(entry).isFile()) return null;
    const target = /^gitdir:\s*(.+)/m.exec(fs.readFileSync(entry, 'utf8'))?.[1];
    return target ? realOrResolved(path.resolve(dir, target.trim())) : null;
  } catch {
    return null;
  }
}

async function ownGitDir(root: string, isRepo: boolean): Promise<string | null> {
  const common = isRepo ? ((await deps.runGit(root, ['rev-parse', '--git-common-dir'])) || '').trim() : '';
  return common ? realOrResolved(path.resolve(root, common)) : null;
}

async function submodulePaths(root: string, isRepo: boolean): Promise<Set<string>> {
  const submodules = new Set<string>();
  if (!isRepo || !fs.existsSync(path.join(root, '.gitmodules'))) return submodules;
  // -z: each entry is "key\nvalue\0" (a submodule's name, in its key, may hold spaces).
  const out = await deps.runGit(root, ['config', '-z', '-f', '.gitmodules', '--get-regexp', '^submodule\\..*\\.path$']);
  for (const entry of (out || '').split('\0')) {
    const nl = entry.indexOf('\n');
    const rel = nl >= 0 ? withoutTrailing(entry.slice(nl + 1).trim(), '/') : '';
    if (rel && !path.isAbsolute(rel) && !rel.split('/').includes('..')) submodules.add(rel);
  }
  return submodules;
}

/** What a folder with a .git entry is; null for a worktree of the folder's own repository. */
function moduleAt(dir: string, rel: string, { ownGit, submodules }: OwnRepo): ModuleHit | null {
  if (submodules.has(rel)) return { rel, kind: 'submodule' };
  const target = gitFileTarget(dir);
  // A worktree of the folder's own repository: its gitdir is under the folder's common git dir.
  const own = target && ownGit && (target === ownGit || isInsidePath(target, ownGit));
  return own ? null : { rel, kind: target ? 'checkout' : 'clone' };
}

/** The folders to look into below `dir`. */
function childFolders(dir: string, rel: string, submodules: Set<string>): string[] {
  let entries: Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const out: string[] = [];
  for (const entry of entries) {
    // A link's dirent is not a directory: links are never followed.
    if (!entry.isDirectory() || entry.name === '.git' || MODULE_SKIP.has(entry.name)) continue;
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    // Hidden folders (tools' own, which CBM leaves out) only when a submodule lives there.
    if (entry.name.startsWith('.') && ![...submodules].some((s) => s === childRel || s.startsWith(`${childRel}/`))) continue;
    out.push(path.join(dir, entry.name));
  }
  return out;
}

function walkModules(root: string, repo: OwnRepo): { found: ModuleHit[]; limited: boolean } {
  const found: ModuleHit[] = [];
  const queue = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (queue.length) {
    if (visited >= MODULE_MAX_DIRS || found.length >= MODULE_MAX) return { found, limited: true };
    const { dir, depth } = present(queue.shift(), 'folder to read');
    visited += 1;
    const rel = path.relative(root, dir).split(path.sep).join('/');
    if (depth > 0 && hasGitEntry(dir)) {
      const hit = moduleAt(dir, rel, repo);
      if (hit) found.push(hit);
      continue;
    }
    if (depth >= MODULE_DEPTH) continue;
    queue.push(...childFolders(dir, rel, repo.submodules).map((child) => ({ dir: child, depth: depth + 1 })));
  }
  return { found, limited: false };
}

/**
 * The repositories inside a folder (submodules, clones, checkouts of other
 * repositories), at most MODULE_DEPTH levels down, without going into
 * node_modules and the like or into a repository found. A checkout of the
 * folder's own repository (a worktree of it, e.g. under .claude/worktrees) is
 * the same code, not a module. [{ rel, kind }] and whether the walk stopped short.
 */
export async function findModules(folderPath: string): Promise<{ modules: ModuleHit[]; limited: boolean }> {
  const root = realOrResolved(folderPath);
  const isRepo = fs.existsSync(path.join(root, '.git'));
  const ownGit = await ownGitDir(root, isRepo);
  const submodules = await submodulePaths(root, isRepo);
  const { found, limited } = walkModules(root, { ownGit, submodules });
  for (const rel of submodules) {
    if (!found.some((m) => m.rel === rel) && fs.existsSync(path.join(root, rel))) found.push({ rel, kind: 'submodule' });
  }
  found.sort((a, b) => a.rel.localeCompare(b.rel));
  return { modules: found, limited };
}

/** A folder's CBM name, whichever project named it. */
function namesOf(folderPath: string): string | null {
  for (const project of deps.db.listProjects()) {
    const n = settingsFor(project.id).names[folderPath];
    if (n) return n;
  }
  return null;
}

function stateOf(own: boolean | undefined, name: string | null | undefined): string {
  if (own) return 'own';
  return name ? 'in' : 'unknown';
}

/** The repositories found, each with the graph its code is in as far as the folders say. */
function moduleEntries(folderPath: string, found: ModuleHit[], name: string | null | undefined): ModuleEntry[] {
  const known = allKnowledgeFolders();
  const knownByReal = new Map<string, FolderEntry>([...known.values()].map((e) => [realOrResolved(e.path), e]));
  const real = realOrResolved(folderPath);
  return found.map((m): ModuleEntry => {
    const abs = path.join(folderPath, ...m.rel.split('/'));
    const entry = knownByReal.get(path.join(real, ...m.rel.split('/')));
    const own = entry && entry.indexed;
    return { path: abs, rel: m.rel, kind: m.kind, attached: !!entry, state: stateOf(own, name), gaps: 0, graph: own ? namesOf(entry.path) || null : name };
  });
}

/** What CBM flagged inside one repository of the folder's graph, or that it is in none. */
function noteScope(asked: ModuleEntry[], scope: CoverageScope): void {
  const m = asked.find((x) => x.rel === (scope.requested_scope || scope.scope));
  if (!m) return;
  const entries = Array.isArray(scope.entries) ? scope.entries : [];
  if (entries.some((e) => e && e.kind === 'not_indexed_dir' && withoutTrailing(textOf(e.path || ''), '/') === m.rel)) {
    m.state = 'out';
    m.graph = null;
  } else {
    // A repository's own .git is always left out: not a gap in its code.
    m.gaps = entries.filter((e) => e && !/(^|\/)\.git\/?$/.test(textOf(e.path || ''))).length;
  }
}

async function markGaps(asked: ModuleEntry[], name: string | null | undefined): Promise<void> {
  for (let i = 0; i < asked.length; i += SCOPES_MAX) {
    const chunk = asked.slice(i, i + SCOPES_MAX);
    let answer: CoverageAnswer | null | undefined;
    try {
      answer = await deps.client.call('check_index_coverage', { project: name, scopes: chunk.map((m) => m.rel), scope_limit: 50 });
    } catch {
      continue;
    }
    for (const scope of Array.isArray(answer?.scopes) ? answer.scopes : []) noteScope(chunk, scope);
  }
}

/**
 * The repositories inside a folder of the project, and where their code is:
 *  - 'own': a folder of the tab with a graph of its own (left out of this one);
 *  - 'in': in this folder's graph (gaps: what CBM flagged inside it);
 *  - 'out': in no graph, left out by this folder's rules (ignored by git or
 *    .cbmignore): attach it to give it a graph of its own;
 *  - 'unknown': this folder has no graph yet.
 */
export async function modules(projectId: string, folderPath: string): Promise<ModulesResult> {
  requireFolder(projectId, folderPath);
  const { modules: found, limited } = await findModules(folderPath);
  const settings = settingsFor(projectId);
  const name = settings.indexed[folderPath] ? settings.names[folderPath] : null;
  const list = moduleEntries(folderPath, found, name);
  await markGaps(
    list.filter((m) => m.state === 'in'),
    name,
  );
  const result: ModulesResult = { ok: true, folder: folderPath, modules: list, limited, at: deps.now() };
  const before = JSON.stringify(memory.moduleCache.get(folderPath)?.modules || null);
  memory.moduleCache.set(folderPath, result);
  if (before !== JSON.stringify(list)) for (const id of projectsWithFolder(folderPath)) briefChanged(id);
  return result;
}
