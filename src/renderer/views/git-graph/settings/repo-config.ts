// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's config (RepoConfig): applied onto the tab's working state and the slices, and patched through the
// main process (a module settings.ts builds on and re-exports).
import type { GgApiResult as ApiResult, RepoConfig } from '../types';
import { pageDeps } from '../page-deps';
import { gitGraphSendPatch, gitGraphWithPatches } from './config-patches';
import type { GgProject, GgRepo, RepoSlice, SettingsState } from './settings-types';

const gitGraphApi = (name: string, ...args: unknown[]): Promise<ApiResult | null> => pageDeps.gitGraphApi(name, ...args);

// --- Applying a loaded RepoConfig onto the tab's working state ---

export function gitGraphApplyRepoConfigToState(state: SettingsState, answered: RepoConfig | null | undefined): void {
  if (!answered) return;
  const config = gitGraphWithPatches(state.selectedRepo, answered);
  applyRepoConfig(state, config);
  state.showRemoteBranches = config.showRemoteBranches !== undefined ? config.showRemoteBranches : state.showRemoteBranches;
  state.order = config.commitsOrder || state.order;
  state.firstParentOnly = !!config.onlyFollowFirstParent;
  state.muteMergeCommits = config.muteMergeCommits !== undefined ? config.muteMergeCommits : state.muteMergeCommits;
  state.muteNonAncestors = !!config.muteNonAncestors;
  state.columnWidths = config.columnWidths || state.columnWidths;
  // With several repositories shown, the primary's own slice follows it.
  const slice = state.slices && state.slices.get(String(state.selectedRepo));
  if (slice) applyRepoConfig(slice, config);
}

/**
 * The part of a repository's config that decides what its slice of a History
 * of several repositories asks git for. Order, first parent, Show Remote and the
 * column widths are the primary's for them all (gitGraphApplyRepoConfigToState).
 */
export function gitGraphApplyRepoConfigToSlice(slice: RepoSlice, answered: RepoConfig | null | undefined): void {
  if (answered) applyRepoConfig(slice, gitGraphWithPatches(slice.path, answered));
}

/** What the state (for the primary) and a slice both keep of a repository's config. */
function applyRepoConfig(view: RepoSlice, config: RepoConfig): void {
  view.repoConfig = config;
  view.branchSelection = config.branchDropdownSelection || view.branchSelection;
  view.showTags = config.showTags !== undefined ? config.showTags : true;
  view.showStashesPref = config.showStashes !== undefined ? config.showStashes : true;
  view.showUncommittedChangesPref = config.showUncommittedChanges !== undefined ? config.showUncommittedChanges : true;
  view.includeReflogCommits = !!config.includeCommitsMentionedByReflogs;
}

// --- Persisting a RepoConfig patch, live ---

export function gitGraphSelectedRepo(state: SettingsState): GgRepo | undefined {
  return (state.repositories || []).find((r) => r.path === state.selectedRepo);
}

export async function gitGraphPatchRepoConfig(project: GgProject, state: SettingsState, patch: Record<string, unknown>): Promise<ApiResult | null> {
  const repo = gitGraphSelectedRepo(state);
  if (!repo) return null;
  const result = await gitGraphSendPatch(repo.path, patch, () => gitGraphApi('setGitGraphRepoConfig', project.id, repo.path, patch));
  if (result && result.ok) gitGraphApplyRepoConfigToState(state, result.config);
  return result;
}

/** A patch to the config of any repository shown: the primary's goes through gitGraphPatchRepoConfig, another one's lands on its slice. */
export async function gitGraphPatchRepoConfigFor(project: GgProject, state: SettingsState, path: string | null | undefined, patch: Record<string, unknown>): Promise<ApiResult | null> {
  if (!path || path === state.selectedRepo) return gitGraphPatchRepoConfig(project, state, patch);
  const result = await gitGraphSendPatch(path, patch, () => gitGraphApi('setGitGraphRepoConfig', project.id, path, patch));
  const slice = state.slices && state.slices.get(path);
  if (result && result.ok && slice) gitGraphApplyRepoConfigToSlice(slice, result.config);
  return result;
}
