// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's modules ask of each other's modules and of the rest of the page: the settings,
// the compare popup, the menus and dialogs, the repository tabs, the project page's selection, the
// context menu, the editor's viewers. Called through this one object and looked up when used. The
// modules that import this one are given to it (setGitGraphModules), the others are imported. In the
// page every entry is the function itself; the tests' seam: testing/page-deps.js points an entry at
// the stub a test put on globalThis under the same name.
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
import type { renderOverview } from '../project-page/overview-page';
import { withReveal } from '../sidebar/reveal';
import { gitRepoColors, gitRepoSelectOnly, gitRepoSelectionOf, gitRepoTabLabel, gitRepoToggle, gitWireRepoTabs } from '../worktrees/repo-tabs';
import { lateBound } from '../../state/late-bound';
import type * as Compare from './compare/compare';
import type * as Data from './data';
import type * as Details from './details';
import type * as Find from './find';
import type * as Paint from './paint';
import * as Dialogs from './dialogs/dialogs';
import type * as MenuCtx from './menu-ctx';
import type * as Menus from './menus/menus';
import type * as Render from './render';
import type * as Settings from './settings/settings';
import type * as State from './state';
import type { GgProject } from './types';

/** The Git Graph's modules that import this one, and the project page's Overview: given by app/wire/git-graph.ts. */
export interface GitGraphModules {
  Compare: typeof Compare;
  Data: typeof Data;
  Details: typeof Details;
  Find: typeof Find;
  MenuCtx: typeof MenuCtx;
  Menus: typeof Menus;
  Paint: typeof Paint;
  Render: typeof Render;
  Settings: typeof Settings;
  State: typeof State;
  renderOverview: typeof renderOverview;
}

let givenModules: GitGraphModules | null = null;

export function setGitGraphModules(given: GitGraphModules): void {
  givenModules = given;
}

const mods = lateBound<GitGraphModules>(() => {
  if (!givenModules) throw new ReferenceError('the modules of the Git Graph are not wired');
  return givenModules;
});

/** A page value (an object, not a function) read when used: the tests' seam takes the value a test put on globalThis. */
const value = <T>(get: () => T): (() => T) & { isValue: true } => Object.assign(get, { isValue: true as const });

/** The arguments of a function as its callers give them: these modules keep their own loose types for states and projects. */
type Loose<A extends unknown[]> = { [K in keyof A]: unknown };

/** A function called with loosely typed arguments: a method's parameters are not held to the caller's types. */
type Loosely<A extends unknown[], R> = { call(...args: Loose<A>): R }['call'];

/** A function looked up when called: the modules are given after this one is loaded, and a test puts its own. */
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
  launchTerminalSession: (options: { projectPath: string; projectId: string }): unknown => withReveal('launchTerminalSession', launchTerminalSession)({ ...options, projectId: splitVcsId(options.projectId).projectId }),
  openCommitDialog: late(() => openCommitDialog),
  knGitMenuItems: late(() => knGitMenuItems),
  // The project page
  selectedProject: (): GgProject | null | undefined => projectOnScreen<GgProject>(projectHelpers().selectedProject(), (project) => projectHelpers().projectTab(project)),
  projectTab: (project: GgProject): string => viewsTab(project, (plain) => projectHelpers().projectTab(plain)),
  setProjectTab: (project: GgProject, tab: string): void => projectHelpers().setProjectTab(plainProject(project), tabOfView(project, tab)),
  projectGitView: late(() => projectGitView),
  setProjectGitView: late(() => setProjectGitView),
  renderOverview: late(() => mods.renderOverview),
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
  gitGraphIcon: late(() => mods.Render.gitGraphIcon),
  gitGraphPlainHash: <K>(key: K): string | K => mods.Render.gitGraphPlainHash(key),
  gitGraphFileStatusGlyph: late(() => mods.Render.gitGraphFileStatusGlyph),
  gitGraphDiffStatHtml: late(() => mods.Render.gitGraphDiffStatHtml),
  gitGraphDetailsView: late(() => mods.State.gitGraphDetailsView),
  gitGraphDetailsRepoPath: late(() => mods.State.gitGraphDetailsRepoPath),
  gitGraphIsMulti: late(() => mods.State.gitGraphIsMulti),
  gitGraphPatchRepoConfig: late(() => mods.Settings.gitGraphPatchRepoConfig),
  gitGraphPatchRepoConfigFor: late(() => mods.Settings.gitGraphPatchRepoConfigFor),
  gitGraphPatchGlobalPrefs: late(() => mods.Settings.gitGraphPatchGlobalPrefs),
  gitGraphApplyRepoConfigToState: late(() => mods.Settings.gitGraphApplyRepoConfigToState),
  gitGraphApplyRepoConfigToSlice: late(() => mods.Settings.gitGraphApplyRepoConfigToSlice),
  gitGraphApplyGlobalPrefsToState: late(() => mods.Settings.gitGraphApplyGlobalPrefsToState),
  gitGraphApplyOnLoadSelection: late(() => mods.Settings.gitGraphApplyOnLoadSelection),
  gitGraphMaybePromptTrust: late(() => mods.Settings.gitGraphMaybePromptTrust),
  gitGraphLoadInitialPreferences: late(() => mods.Settings.gitGraphLoadInitialPreferences),
  gitGraphSortRepositories: late(() => mods.Settings.gitGraphSortRepositories),
  gitGraphVisibleRemotes: late(() => mods.Settings.gitGraphVisibleRemotes),
  gitGraphRenderSettingsDrawer: late(() => mods.Settings.gitGraphRenderSettingsDrawer),
  gitGraphSetFileReviewed: late(() => mods.Settings.gitGraphSetFileReviewed),
  gitGraphMarkFileReviewedIfActive: late(() => mods.Settings.gitGraphMarkFileReviewedIfActive),
  gitGraphHydrateCodeReviewForDetails: late(() => mods.Settings.gitGraphHydrateCodeReviewForDetails),
  gitGraphCompareCall: late(() => mods.Compare.gitGraphCompareCall),
  gitGraphCompareFileDiff: late(() => mods.Compare.gitGraphCompareFileDiff),
  gitGraphCompareOrder: late(() => mods.Compare.gitGraphCompareOrder),
  gitGraphCompareSpecFor: late(() => mods.Compare.gitGraphCompareSpecFor),
  gitGraphShowComparePopup: late(() => mods.Compare.gitGraphShowComparePopup),
  gitGraphSelectAllHashes: late(() => mods.Compare.gitGraphSelectAllHashes),
  gitGraphReadTargetAttrs: late(() => mods.Menus.gitGraphReadTargetAttrs),
  gitGraphShowContextMenu: late(() => mods.Menus.gitGraphShowContextMenu),
  gitGraphRunImmediateAction: late(() => mods.Menus.gitGraphRunImmediateAction),
  // The menu builders of the right-click dispatch
  gitGraphBuildCommitMenu: late(() => mods.Menus.gitGraphBuildCommitMenu),
  gitGraphBuildUncommittedMenu: late(() => mods.Menus.gitGraphBuildUncommittedMenu),
  gitGraphBuildLocalBranchMenu: late(() => mods.Menus.gitGraphBuildLocalBranchMenu),
  gitGraphBuildRemoteBranchMenu: late(() => mods.Menus.gitGraphBuildRemoteBranchMenu),
  gitGraphBuildTagMenu: late(() => mods.Menus.gitGraphBuildTagMenu),
  gitGraphBuildStashMenu: late(() => mods.Menus.gitGraphBuildStashMenu),
  gitGraphBuildFileMenu: late(() => mods.Menus.gitGraphBuildFileMenu),
  gitGraphBuildColumnHeaderMenu: late(() => mods.Menus.gitGraphBuildColumnHeaderMenu),
  gitGraphBuildLinkMenu: late(() => mods.Menus.gitGraphBuildLinkMenu),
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
  gitGraphApi: late(() => mods.State.gitGraphApi),
  gitGraphStillActive: late(() => mods.Data.gitGraphStillActive),
  gitGraphLoadGraph: late(() => mods.Data.gitGraphLoadGraph),
  gitGraphPaint: late(() => mods.Paint.gitGraphPaint),
  gitGraphReloadSlice: late(() => mods.Data.gitGraphReloadSlice),
  gitGraphInitProjectFolder: late(() => mods.Data.gitGraphInitProjectFolder),
  gitGraphFocusPending: late(() => mods.Data.gitGraphFocusPending),
  gitGraphOpenPendingUncommitted: late(() => mods.Data.gitGraphOpenPendingUncommitted),
  gitGraphRenderDetailsPanel: late(() => mods.Details.gitGraphRenderDetailsPanel),
  gitGraphOpenContextMenu: late(() => mods.MenuCtx.gitGraphOpenContextMenu),
  gitGraphHandleDoubleClick: late(() => mods.MenuCtx.gitGraphHandleDoubleClick),
  gitGraphPaintDetailsOnly: late(() => mods.Details.gitGraphPaintDetailsOnly),
  gitGraphToggleSettings: late(() => mods.Find.gitGraphToggleSettings),
  gitGraphShowCheckoutCommitDialog: late(() => Dialogs.gitGraphShowCheckoutCommitDialog),
};
