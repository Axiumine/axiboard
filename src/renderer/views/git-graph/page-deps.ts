// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's modules ask of each other's modules and of the rest of the page: the settings,
// the compare popup, the menus and dialogs, the repository tabs, the project page's selection, the
// context menu, the editor's viewers. Imported from the modules that define them and called through
// this one object, looked up when used (never at module top level: the views import each other in a
// cycle). In the page every entry is the function itself; the tests' seam: testing/page-deps.js points
// an entry at the stub a test put on globalThis under the same name.
import { computeGitGraphLayout } from '../../../../shared/src/git-graph-layout';
import { closeContextMenu, openContextMenu, showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { escapeAttr, escapeHtml } from '../../ui/utils';
import { launchTerminalSession } from '../dialogs/session-launch';
import { openCommitDialog } from '../git-changes/commit-dialog';
import { buildGitChangeTree, gitTreeRows, projectGitView, setProjectGitView } from '../git-workspace/workspace';
import type { GitTreeNode, GitTreeRow } from '../git-workspace/workspace';
import { knGitMenuItems } from '../knowledge/links';
import { splitVcsId } from '../../../../shared/src/vcs-id';
import { plainProject, projectOnScreen, tabOfView, viewsTab } from '../git-workspace/vcs-scope';
import { hgMenu } from '../git-workspace/vcs-words';
import type { MenuEntry, MenuPosition } from '../../ui/menu-model';
import { projectHelpers } from '../projects/helpers-island';
import { pathBasename } from '../projects/helpers';
import { renderOverview } from '../project-page/overview-page';
import { withReveal } from '../sidebar/reveal';
import { gitRepoColors, gitRepoSelectOnly, gitRepoSelectionOf, gitRepoTabLabel, gitRepoToggle, gitWireRepoTabs } from '../worktrees/repo-tabs';
import * as Compare from './compare/compare';
import * as Data from './data';
import * as Details from './details';
import * as Find from './find';
import * as Paint from './paint';
import * as Dialogs from './dialogs/dialogs';
import * as Menus from './menus/menus';
import * as Render from './render';
import * as Settings from './settings/settings';
import * as State from './state';
import type { GgProject } from './types';

/** A page value (an object, not a function) read when used: the tests' seam takes the value a test put on globalThis. */
const value = <T>(get: () => T): (() => T) & { isValue: true } => Object.assign(get, { isValue: true as const });

/** The arguments of a function as its callers give them: these modules keep their own loose types for states and projects. */
type Loose<A extends unknown[]> = { [K in keyof A]: unknown };

/** A function called with loosely typed arguments: a method's parameters are not held to the caller's types. */
type Loosely<A extends unknown[], R> = { call(...args: Loose<A>): R }['call'];

/** A function looked up when called: the module it comes from may not be loaded yet when this one is (import cycles). */
const late = <A extends unknown[], R>(get: () => (...args: A) => R) => {
  const loosely: () => Loosely<A, R> = get;
  return (...args: Loose<A>): R => loosely()(...args);
};

export const pageDeps = {
  // The page's own helpers
  escapeHtml: late(() => escapeHtml),
  escapeAttr: late(() => escapeAttr),
  PICONS: value(() => PICONS),
  pathBasename: late(() => pathBasename),
  /** The layout function itself (the tab resolves it once per paint). */
  computeGitGraphLayout: value((): Render.GgLayoutFn => computeGitGraphLayout),
  showContextMenu: late(() => (items: readonly MenuEntry[], position?: MenuPosition | null) => showContextMenu(hgMenu(items), position)),
  closeContextMenu: late(() => closeContextMenu),
  /** The open context menu, or null. */
  openContextMenu: late(() => openContextMenu),
  launchTerminalSession: (options: { projectPath: string; projectId: string }): unknown =>
    withReveal('launchTerminalSession', launchTerminalSession)({ ...options, projectId: splitVcsId(options.projectId).projectId }),
  openCommitDialog: late(() => openCommitDialog),
  knGitMenuItems: late(() => knGitMenuItems),
  // The project page
  selectedProject: (): GgProject | null | undefined => projectOnScreen<GgProject>(projectHelpers().selectedProject(), project => projectHelpers().projectTab(project)),
  projectTab: (project: GgProject): string => viewsTab(project, plain => projectHelpers().projectTab(plain)),
  setProjectTab: (project: GgProject, tab: string): void => projectHelpers().setProjectTab(plainProject(project), tabOfView(project, tab)),
  projectGitView: late(() => projectGitView),
  setProjectGitView: late(() => setProjectGitView),
  renderOverview: late(() => renderOverview),
  buildGitChangeTree: <C extends { path?: unknown }>(changes: C[]): GitTreeNode<C>[] => buildGitChangeTree(changes),
  gitTreeRows: <C>(tree: GitTreeNode<C>[], collapsed: Set<string>, keyPrefix: string): GitTreeRow<C>[] => gitTreeRows(tree, collapsed, keyPrefix),
  // The repository tabs
  gitRepoColors: late(() => gitRepoColors),
  gitRepoTabLabel: late(() => gitRepoTabLabel),
  gitRepoSelectionOf: late(() => gitRepoSelectionOf),
  gitRepoSelectOnly: late(() => gitRepoSelectOnly),
  gitRepoToggle: late(() => gitRepoToggle),
  gitWireRepoTabs: late(() => gitWireRepoTabs),
  // The Git Graph's own modules
  gitGraphIcon: late(() => Render.gitGraphIcon),
  gitGraphPlainHash: <K>(key: K): string | K => Render.gitGraphPlainHash(key),
  gitGraphFileStatusGlyph: late(() => Render.gitGraphFileStatusGlyph),
  gitGraphDiffStatHtml: late(() => Render.gitGraphDiffStatHtml),
  gitGraphDetailsView: late(() => State.gitGraphDetailsView),
  gitGraphDetailsRepoPath: late(() => State.gitGraphDetailsRepoPath),
  gitGraphIsMulti: late(() => State.gitGraphIsMulti),
  gitGraphPatchRepoConfig: late(() => Settings.gitGraphPatchRepoConfig),
  gitGraphPatchRepoConfigFor: late(() => Settings.gitGraphPatchRepoConfigFor),
  gitGraphPatchGlobalPrefs: late(() => Settings.gitGraphPatchGlobalPrefs),
  gitGraphApplyRepoConfigToState: late(() => Settings.gitGraphApplyRepoConfigToState),
  gitGraphApplyRepoConfigToSlice: late(() => Settings.gitGraphApplyRepoConfigToSlice),
  gitGraphApplyGlobalPrefsToState: late(() => Settings.gitGraphApplyGlobalPrefsToState),
  gitGraphApplyOnLoadSelection: late(() => Settings.gitGraphApplyOnLoadSelection),
  gitGraphMaybePromptTrust: late(() => Settings.gitGraphMaybePromptTrust),
  gitGraphLoadInitialPreferences: late(() => Settings.gitGraphLoadInitialPreferences),
  gitGraphSortRepositories: late(() => Settings.gitGraphSortRepositories),
  gitGraphVisibleRemotes: late(() => Settings.gitGraphVisibleRemotes),
  gitGraphRenderSettingsDrawer: late(() => Settings.gitGraphRenderSettingsDrawer),
  gitGraphSetFileReviewed: late(() => Settings.gitGraphSetFileReviewed),
  gitGraphMarkFileReviewedIfActive: late(() => Settings.gitGraphMarkFileReviewedIfActive),
  gitGraphHydrateCodeReviewForDetails: late(() => Settings.gitGraphHydrateCodeReviewForDetails),
  gitGraphCompareCall: late(() => Compare.gitGraphCompareCall),
  gitGraphCompareFileDiff: late(() => Compare.gitGraphCompareFileDiff),
  gitGraphCompareOrder: late(() => Compare.gitGraphCompareOrder),
  gitGraphCompareSpecFor: late(() => Compare.gitGraphCompareSpecFor),
  gitGraphShowComparePopup: late(() => Compare.gitGraphShowComparePopup),
  gitGraphSelectAllHashes: late(() => Compare.gitGraphSelectAllHashes),
  gitGraphReadTargetAttrs: late(() => Menus.gitGraphReadTargetAttrs),
  gitGraphShowContextMenu: late(() => Menus.gitGraphShowContextMenu),
  gitGraphRunImmediateAction: late(() => Menus.gitGraphRunImmediateAction),
  // The menu builders of the right-click dispatch
  gitGraphBuildCommitMenu: late(() => Menus.gitGraphBuildCommitMenu),
  gitGraphBuildUncommittedMenu: late(() => Menus.gitGraphBuildUncommittedMenu),
  gitGraphBuildLocalBranchMenu: late(() => Menus.gitGraphBuildLocalBranchMenu),
  gitGraphBuildRemoteBranchMenu: late(() => Menus.gitGraphBuildRemoteBranchMenu),
  gitGraphBuildTagMenu: late(() => Menus.gitGraphBuildTagMenu),
  gitGraphBuildStashMenu: late(() => Menus.gitGraphBuildStashMenu),
  gitGraphBuildFileMenu: late(() => Menus.gitGraphBuildFileMenu),
  gitGraphBuildColumnHeaderMenu: late(() => Menus.gitGraphBuildColumnHeaderMenu),
  gitGraphBuildLinkMenu: late(() => Menus.gitGraphBuildLinkMenu),
  // The dialogs the menus open by name
  gitGraphShowAddTagDialog: late(() => Dialogs.gitGraphShowAddTagDialog),
  gitGraphShowApplyStashDialog: late(() => Dialogs.gitGraphShowApplyStashDialog),
  gitGraphShowCheckoutRemoteBranchDialog: late(() => Dialogs.gitGraphShowCheckoutRemoteBranchDialog),
  gitGraphShowCherryPickDialog: late(() => Dialogs.gitGraphShowCherryPickDialog),
  gitGraphShowCleanUntrackedDialog: late(() => Dialogs.gitGraphShowCleanUntrackedDialog),
  gitGraphShowCreateBranchDialog: late(() => Dialogs.gitGraphShowCreateBranchDialog),
  gitGraphShowDeleteBranchDialog: late(() => Dialogs.gitGraphShowDeleteBranchDialog),
  gitGraphShowDeleteRemoteBranchDialog: late(() => Dialogs.gitGraphShowDeleteRemoteBranchDialog),
  gitGraphShowDeleteTagDialog: late(() => Dialogs.gitGraphShowDeleteTagDialog),
  gitGraphShowDropCommitDialog: late(() => Dialogs.gitGraphShowDropCommitDialog),
  gitGraphShowDropStashDialog: late(() => Dialogs.gitGraphShowDropStashDialog),
  gitGraphShowFetchIntoLocalBranchDialog: late(() => Dialogs.gitGraphShowFetchIntoLocalBranchDialog),
  gitGraphShowMergeDialog: late(() => Dialogs.gitGraphShowMergeDialog),
  gitGraphShowPopStashDialog: late(() => Dialogs.gitGraphShowPopStashDialog),
  gitGraphShowPullBranchDialog: late(() => Dialogs.gitGraphShowPullBranchDialog),
  gitGraphShowPushBranchDialog: late(() => Dialogs.gitGraphShowPushBranchDialog),
  gitGraphShowPushTagDialog: late(() => Dialogs.gitGraphShowPushTagDialog),
  gitGraphShowRebaseDialog: late(() => Dialogs.gitGraphShowRebaseDialog),
  gitGraphShowRenameBranchDialog: late(() => Dialogs.gitGraphShowRenameBranchDialog),
  gitGraphShowResetFileToRevisionDialog: late(() => Dialogs.gitGraphShowResetFileToRevisionDialog),
  gitGraphShowResetToCommitDialog: late(() => Dialogs.gitGraphShowResetToCommitDialog),
  gitGraphShowResetUncommittedDialog: late(() => Dialogs.gitGraphShowResetUncommittedDialog),
  gitGraphShowRevertDialog: late(() => Dialogs.gitGraphShowRevertDialog),
  gitGraphShowStashCreateBranchDialog: late(() => Dialogs.gitGraphShowStashCreateBranchDialog),
  gitGraphShowStashPushDialog: late(() => Dialogs.gitGraphShowStashPushDialog),
  gitGraphShowTagDetailsDialog: late(() => Dialogs.gitGraphShowTagDetailsDialog),
  // The settings drawer's dialogs, by name
  gitGraphShowTrustRepoConfigDialog: late(() => Dialogs.gitGraphShowTrustRepoConfigDialog),
  gitGraphShowAddRemoteDialog: late(() => Dialogs.gitGraphShowAddRemoteDialog),
  gitGraphShowEditRemoteDialog: late(() => Dialogs.gitGraphShowEditRemoteDialog),
  gitGraphShowDeleteRemoteDialog: late(() => Dialogs.gitGraphShowDeleteRemoteDialog),
  gitGraphShowFetchRemoteDialog: late(() => Dialogs.gitGraphShowFetchRemoteDialog),
  gitGraphShowUserDetailsDialog: late(() => Dialogs.gitGraphShowUserDetailsDialog),
  gitGraphShowIssueLinkingDialog: late(() => Dialogs.gitGraphShowIssueLinkingDialog),
  gitGraphShowPullRequestConfigDialog: late(() => Dialogs.gitGraphShowPullRequestConfigDialog),
  // The tab's own functions, which the settings call back
  gitGraphApi: late(() => State.gitGraphApi),
  gitGraphStillActive: late(() => Data.gitGraphStillActive),
  gitGraphLoadGraph: late(() => Data.gitGraphLoadGraph),
  gitGraphPaint: late(() => Paint.gitGraphPaint),
  gitGraphPaintDetailsOnly: late(() => Details.gitGraphPaintDetailsOnly),
  gitGraphToggleSettings: late(() => Find.gitGraphToggleSettings),
  gitGraphShowCheckoutCommitDialog: late(() => Dialogs.gitGraphShowCheckoutCommitDialog),
};
