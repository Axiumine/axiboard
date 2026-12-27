// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph settings decide from what they are given alone: the remotes that show, the selection a repository
// opens with, and what a repository's own config file would set. A leaf: it imports no module of the view.
import type { GlobalPrefs, GlobalPrefsView, RepoConfig } from '../types';
import { fieldsIn } from '../../../../common/unknown-values';
import type { SettingsState } from './settings-types';

export const GG_EXTERNAL_CONFIG_FILENAME = '.axiboard-git-graph.json';
export const GG_EXTERNAL_CONFIG_FIELDS = ['issueLinking', 'pullRequestProvider', 'customDisplayName'];

// --- Per-remote branch visibility ---

export function gitGraphVisibleRemotes<R extends { remote?: string; name?: string }>(remotes: readonly R[] | null | undefined, perRemoteVisibility?: Record<string, unknown> | null): R[] {
  const hidden = perRemoteVisibility || {};
  return (remotes || []).filter((r) => hidden[String(r.remote || r.name)] !== false);
}

// --- On-load behaviour — applied once, right after a repo's
// config is first read for this tab-open, before the first commit query. ---

export function gitGraphApplyOnLoadSelection(state: SettingsState, repoConfig: RepoConfig, headBranchName: string | null | undefined): void {
  if (repoConfig.onLoadShowSpecificBranches && repoConfig.onLoadShowSpecificBranches.length) {
    state.branchSelection = [...repoConfig.onLoadShowSpecificBranches];
  } else if (repoConfig.onLoadShowCheckedOutBranch && headBranchName) {
    state.branchSelection = [headBranchName];
  }
}

// --- Repo-committed external config summary, for the trust dialog ---

export function gitGraphSummarizeExternalConfig(parsed: unknown): Record<string, unknown> | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const fields = GG_EXTERNAL_CONFIG_FIELDS.filter((key) => key in parsed);
  if (!fields.length) return null;
  // Flat shape, matching what gitGraphSummarizeTrustFields (git-graph-dialogs)
  // reads straight off its `summary` argument.
  return Object.fromEntries(fields.map((k) => [k, fieldsIn(parsed)[k]]));
}

export function gitGraphAdvancedPrefsJson(prefs: GlobalPrefs): string {
  return JSON.stringify(
    {
      dialogDefaults: prefs.dialogDefaults,
      contextMenuActionsVisibility: prefs.contextMenuActionsVisibility,
      customBranchGlobPatterns: prefs.customBranchGlobPatterns,
      customPullRequestProviders: prefs.customPullRequestProviders,
      customEmojiShortcodeMappings: prefs.customEmojiShortcodeMappings,
    },
    null,
    2,
  );
}

/** What the Global Preferences panel shows. */
export function gitGraphGlobalPreferencesProps(state: SettingsState): { prefs: GlobalPrefsView; advancedJson: string } {
  const prefs = state.globalPrefs || {};
  return { prefs, advancedJson: gitGraphAdvancedPrefsJson(prefs) };
}
