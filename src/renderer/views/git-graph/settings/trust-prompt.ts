// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The question about what a repository's own config file would set, asked once before it is trusted, and the way the
// settings open a dialog that may not be there (settings.ts re-exports all of it).
import type { GgApiResult } from '../types';
import { pageDeps } from '../page-deps';
import { GG_EXTERNAL_CONFIG_FILENAME, gitGraphSummarizeExternalConfig } from './settings-rules';
import type { GgProject, GgRepo, SettingsState } from './settings-types';

const gitGraphApi = (name: string, ...args: unknown[]): Promise<GgApiResult | null> => pageDeps.gitGraphApi(name, ...args);

const isDialog = (fn: unknown): fn is (...args: unknown[]) => Promise<unknown> => typeof fn === 'function'; // a dialog answers once it is closed
export function gitGraphOptionalDialog(name: string, ...args: unknown[]): Promise<unknown> {
  const fn: unknown = Reflect.get(pageDeps, name);
  if (!isDialog(fn)) {
    // Not one of the dialogs page-deps.ts knows: never a native alert popup, just decline the open.
    console.error(`Git Graph: ${name} is not available yet.`);
    return Promise.resolve(null);
  }
  return fn(...args);
}

/**
 * getGitGraphRepoConfig() deliberately never reveals an untrusted file's
 * contents (that's the whole point of "not applied until trusted"), so
 * there's no signal in that endpoint's reply for "a file exists but isn't
 * trusted yet" vs. the ordinary case of no such file at all. The generic
 * project-file reader (already used by the Files tab, not something this
 * tab introduces) doubles as that missing signal here: it just reads bytes
 * within the repo folder with no opinion on trust.
 */
export async function gitGraphDetectExternalConfigSummary(repo: GgRepo): Promise<Record<string, unknown> | null> {
  const result = await gitGraphApi('readProjectFile', repo.path, GG_EXTERNAL_CONFIG_FILENAME);
  if (!result || !result.ok || typeof result.content !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.content);
  } catch {
    return null;
  }
  return gitGraphSummarizeExternalConfig(parsed);
}

/** Whether to ask about the repository's file: once, while its config is not trusted. It is then marked as asked. */
function takesTrustPrompt(state: SettingsState, repo: GgRepo): boolean {
  if (!state.repoConfig || state.repoConfig.trustedExternalConfig) return false;
  if (!state.trustPromptShownFor) state.trustPromptShownFor = new Set();
  if (state.trustPromptShownFor.has(repo.path)) return false;
  state.trustPromptShownFor.add(repo.path);
  return true;
}

export async function gitGraphMaybePromptTrust(project: GgProject, state: SettingsState, body: HTMLElement, repo: GgRepo | null | undefined): Promise<void> {
  if (!repo || !takesTrustPrompt(state, repo)) return;
  const summary = await gitGraphDetectExternalConfigSummary(repo);
  if (!summary) return;
  // Looked at again after each answer: the tab may have gone meanwhile.
  const stillShown = (): boolean => pageDeps.gitGraphStillActive(project) && body.isConnected;
  if (!stillShown() || state.selectedRepo !== repo.path) return;
  const ctx = { projectId: project.id, folderPath: repo.path };
  const decision = await gitGraphOptionalDialog('gitGraphShowTrustRepoConfigDialog', ctx, summary);
  if (decision === null || decision === undefined) return; // dismissed without a decision; asked once, leave it
  await gitGraphApi('trustGitGraphRepoConfig', project.id, repo.path, !!decision);
  if (stillShown()) await pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
}
