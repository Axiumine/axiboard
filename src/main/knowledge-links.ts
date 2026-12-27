// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cross-repo links of a project (knowledge.ts): CROSS_* edges between its folders' graphs, where one calls
// the other's HTTP routes, queues and the like.

import { messageIn } from '../common/unknown-values';
import { deps, memory } from './knowledge-state';
import { LINK_ERRORS_KEY, linkErrors, requireProject, settingsFor } from './knowledge-settings';
import { changed, isCopy, knowledgeFolders, PROJECT_MODE } from './knowledge-folders';
import { listProjects } from './knowledge-names';
import { overlapping } from './knowledge-ignore';
import { briefChanged } from './knowledge-agents';
import { textOf } from './knowledge-text';
import type { KnowledgeSettings, LinkResult } from './knowledge-types';

/** The folders that take part in cross-repo links: indexed, attached (not the project folder), not a second checkout. */
function linkableFolders(projectId: string): string[] {
  const settings = settingsFor(projectId);
  // A worktree next to its main checkout would only link the same code twice.
  return knowledgeFolders(projectId)
    .filter((f) => f.mode !== PROJECT_MODE && !isCopy(projectId, f))
    .map((f) => f.path)
    .filter((p) => settings.names[p] && settings.indexed[p]);
}

/** Links each indexed folder to the others; one that fails does not keep the others from being linked. */
async function linkEach(names: KnowledgeSettings['names'], indexed: string[]): Promise<{ linked: number; errors: Record<string, string> }> {
  let linked = 0;
  const errors: Record<string, string> = {};
  for (const folder of indexed) {
    const name = names[folder];
    // A folder inside another that could not be left out of its graph is in both:
    // linking the two would only link the same code.
    const targets = indexed.filter((p) => p !== folder && !overlapping(folder, p)).map((p) => names[p]);
    if (!targets.length) continue;
    try {
      await deps.client.call('index_repository', { repo_path: folder, name, mode: 'cross-repo-intelligence', target_projects: targets }, { timeoutMs: 10 * 60 * 1000 });
      linked += 1;
    } catch (err) {
      errors[folder] = textOf(messageIn(err) || err).slice(0, 300);
      deps.log.warn?.('[knowledge] cross-repo link failed', folder, messageIn(err));
    }
  }
  return { linked, errors };
}

async function linkNow(projectId: string): Promise<LinkResult> {
  const settings = settingsFor(projectId);
  const folders = linkableFolders(projectId);
  if (folders.length < 2) return { ok: true, linked: 0 };
  const listed = new Set<string | undefined>((await listProjects()).map((p) => p.name));
  const indexed = folders.filter((p) => listed.has(settings.names[p]));
  if (indexed.length < 2) return { ok: true, linked: 0 };
  const { linked, errors } = await linkEach(settings.names, indexed);
  const before = JSON.stringify(linkErrors(projectId));
  deps.db.setSetting(LINK_ERRORS_KEY + projectId, errors);
  if (before !== JSON.stringify(errors)) briefChanged(projectId);
  changed(projectId, null, 'cross-repo');
  if (!linked) throw new Error(`No folder could be linked: ${Object.values(errors)[0] || 'codebase-memory-mcp did not answer'}`);
  return { ok: true, linked, errors };
}

/**
 * Link the project's indexed folders with each other (CROSS_* edges: one
 * calls the other's HTTP routes, queues, …). Needs two of them.
 */
export function linkCrossRepo(projectId: string): Promise<LinkResult> {
  requireProject(projectId);
  // One link at a time per project: a second asks joins the first.
  const joined = memory.linking.get(projectId);
  if (joined) return joined;
  const run = linkNow(projectId).finally(() => memory.linking.delete(projectId));
  memory.linking.set(projectId, run);
  return run;
}
