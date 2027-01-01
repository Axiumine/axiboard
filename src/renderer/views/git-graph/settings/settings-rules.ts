// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph settings decide from what they are given alone: the remotes that show, the selection a repository
// opens with, and what a repository's own config file would set. A leaf: it imports no module of the view.
import type { GlobalPrefs, GlobalPrefsView, RepoConfig } from '../types';
import type { SettingsState } from './settings-types';
import { openingSelection } from '../../../../../shared/src/git-graph-refs';

export { EXTERNAL_CONFIG_FIELDS as GG_EXTERNAL_CONFIG_FIELDS, EXTERNAL_CONFIG_FILENAME as GG_EXTERNAL_CONFIG_FILENAME, summarizeExternalConfig as gitGraphSummarizeExternalConfig } from '../../../../../shared/src/git-graph-trust';

// --- Per-remote branch visibility ---

export { visibleRemotes as gitGraphVisibleRemotes } from '../../../../../shared/src/git-graph-refs';

// --- On-load behaviour — applied once, right after a repo's
// config is first read for this tab-open, before the first commit query. ---

export function gitGraphApplyOnLoadSelection(state: SettingsState, repoConfig: RepoConfig, headBranchName: string | null | undefined): void {
  const opening = openingSelection(repoConfig, headBranchName);
  if (opening) state.branchSelection = opening;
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
