// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's config (RepoConfig) and the Global Preferences applied onto the tab's working state and the slices (a
// leaf module: settings.ts re-exports it).
import type { GlobalPrefs, RepoConfig } from '../types';
import { gitGraphWithPatches } from './config-patches';
import type { RepoSlice, SettingsState } from './settings-types';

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

/** The dates, the graph and the columns. */
function applyGraphPrefs(state: SettingsState, prefs: GlobalPrefs): void {
  state.dateFormat = prefs.dateFormat || state.dateFormat;
  state.dateType = prefs.dateType === 'commit' ? 'commit' : 'author';
  state.graphStyle = prefs.graphStyle || state.graphStyle;
  state.graphColours = prefs.graphColours || state.graphColours;
  state.columns = prefs.columnVisibility || state.columns;
  state.combineLocalAndRemote = prefs.combineLocalAndRemoteBranchLabels !== false;
  state.uncommittedChangesStyle = prefs.graphUncommittedChangesStyle || state.uncommittedChangesStyle;
}

/** The Commit Details view and its files. */
function applyDetailsPrefs(state: SettingsState, prefs: GlobalPrefs): void {
  state.detailsLocation = (prefs.commitDetailsView && prefs.commitDetailsView.location) || state.detailsLocation;
  state.autoCenterDetails = !prefs.commitDetailsView || prefs.commitDetailsView.autoCenter !== false;
  state.fileViewType = prefs.fileViewType || state.fileViewType;
  state.compactFolders = prefs.compactFolders !== false;
}

/** What is loaded, listed and shown of a message and of a ref. */
function applyListPrefs(state: SettingsState, prefs: GlobalPrefs): void {
  state.initialLoad = prefs.initialLoad || state.initialLoad;
  state.loadMore = prefs.loadMore || state.loadMore;
  state.loadMoreAutomatically = prefs.loadMoreAutomatically !== false;
  state.repositoryDropdownOrder = prefs.repositoryDropdownOrder || 'attachmentOrder';
  state.markdownRendering = prefs.markdownRendering !== false;
  state.referenceLabelAlignment = prefs.referenceLabelAlignment || 'normal';
  state.globalFetchAvatars = !!prefs.fetchAvatars;
}

export function gitGraphApplyGlobalPrefsToState(state: SettingsState, prefs: GlobalPrefs | null | undefined): void {
  if (!prefs) return;
  state.globalPrefs = prefs;
  applyGraphPrefs(state, prefs);
  applyDetailsPrefs(state, prefs);
  applyListPrefs(state, prefs);
}
