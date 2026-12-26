// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/git-graph/dialogs/island.ts (legacy git-graph-dialogs.js's names), for the tests that
// drive a page by them (testing/page-names/README.md): every gitGraph*Dialog and helper, and the two consts.
import * as dialogs from '../../../../../src/renderer/views/git-graph/dialogs/dialogs';
import { pageWindow } from '../../../publish';

type DialogsModule = typeof dialogs;

/** Every function git-graph-dialogs.js defined at the top level, by its global name. */
export const GIT_GRAPH_DIALOGS_GLOBALS: { [Name in keyof DialogsModule as DialogsModule[Name] extends (...args: never[]) => unknown ? Name : never]: DialogsModule[Name] } = {
  gitGraphDefaultsFor: dialogs.gitGraphDefaultsFor,
  gitGraphCheckoutAlwaysAcceptKey: dialogs.gitGraphCheckoutAlwaysAcceptKey,
  gitGraphSubstituteSpaces: dialogs.gitGraphSubstituteSpaces,
  gitGraphValidateRefName: dialogs.gitGraphValidateRefName,
  gitGraphValidateRemoteName: dialogs.gitGraphValidateRemoteName,
  gitGraphConfirmDestructive: dialogs.gitGraphConfirmDestructive,
  gitGraphRunDialogAction: dialogs.gitGraphRunDialogAction,
  gitGraphRunDialogActionMulti: dialogs.gitGraphRunDialogActionMulti,
  gitGraphFieldText: dialogs.gitGraphFieldText,
  gitGraphFieldTextarea: dialogs.gitGraphFieldTextarea,
  gitGraphFieldCheckbox: dialogs.gitGraphFieldCheckbox,
  gitGraphFieldSelect: dialogs.gitGraphFieldSelect,
  gitGraphFieldRemoteList: dialogs.gitGraphFieldRemoteList,
  gitGraphOpenDialog: dialogs.gitGraphOpenDialog,
  gitGraphShowAddTagDialog: dialogs.gitGraphShowAddTagDialog,
  gitGraphShowCreateBranchDialog: dialogs.gitGraphShowCreateBranchDialog,
  gitGraphShowCheckoutCommitDialog: dialogs.gitGraphShowCheckoutCommitDialog,
  gitGraphShowCherryPickDialog: dialogs.gitGraphShowCherryPickDialog,
  gitGraphShowRevertDialog: dialogs.gitGraphShowRevertDialog,
  gitGraphShowDropCommitDialog: dialogs.gitGraphShowDropCommitDialog,
  gitGraphShowMergeDialog: dialogs.gitGraphShowMergeDialog,
  gitGraphShowRebaseDialog: dialogs.gitGraphShowRebaseDialog,
  gitGraphShowResetToCommitDialog: dialogs.gitGraphShowResetToCommitDialog,
  gitGraphShowStashPushDialog: dialogs.gitGraphShowStashPushDialog,
  gitGraphShowResetUncommittedDialog: dialogs.gitGraphShowResetUncommittedDialog,
  gitGraphShowCleanUntrackedDialog: dialogs.gitGraphShowCleanUntrackedDialog,
  gitGraphShowRenameBranchDialog: dialogs.gitGraphShowRenameBranchDialog,
  gitGraphShowDeleteBranchDialog: dialogs.gitGraphShowDeleteBranchDialog,
  gitGraphShowPushBranchDialog: dialogs.gitGraphShowPushBranchDialog,
  gitGraphShowCheckoutRemoteBranchDialog: dialogs.gitGraphShowCheckoutRemoteBranchDialog,
  gitGraphShowDeleteRemoteBranchDialog: dialogs.gitGraphShowDeleteRemoteBranchDialog,
  gitGraphShowFetchIntoLocalBranchDialog: dialogs.gitGraphShowFetchIntoLocalBranchDialog,
  gitGraphShowPullBranchDialog: dialogs.gitGraphShowPullBranchDialog,
  gitGraphShowTagDetailsDialog: dialogs.gitGraphShowTagDetailsDialog,
  gitGraphShowDeleteTagDialog: dialogs.gitGraphShowDeleteTagDialog,
  gitGraphShowPushTagDialog: dialogs.gitGraphShowPushTagDialog,
  gitGraphShowApplyStashDialog: dialogs.gitGraphShowApplyStashDialog,
  gitGraphShowStashCreateBranchDialog: dialogs.gitGraphShowStashCreateBranchDialog,
  gitGraphShowPopStashDialog: dialogs.gitGraphShowPopStashDialog,
  gitGraphShowDropStashDialog: dialogs.gitGraphShowDropStashDialog,
  gitGraphShowResetFileToRevisionDialog: dialogs.gitGraphShowResetFileToRevisionDialog,
  gitGraphShowAddRemoteDialog: dialogs.gitGraphShowAddRemoteDialog,
  gitGraphShowEditRemoteDialog: dialogs.gitGraphShowEditRemoteDialog,
  gitGraphShowDeleteRemoteDialog: dialogs.gitGraphShowDeleteRemoteDialog,
  gitGraphShowFetchRemoteDialog: dialogs.gitGraphShowFetchRemoteDialog,
  gitGraphDiffUserDetailsField: dialogs.gitGraphDiffUserDetailsField,
  gitGraphShowUserDetailsDialog: dialogs.gitGraphShowUserDetailsDialog,
  gitGraphGuessIssueRegex: dialogs.gitGraphGuessIssueRegex,
  gitGraphShowIssueLinkingDialog: dialogs.gitGraphShowIssueLinkingDialog,
  gitGraphShowPullRequestConfigDialog: dialogs.gitGraphShowPullRequestConfigDialog,
  gitGraphSummarizeTrustFields: dialogs.gitGraphSummarizeTrustFields,
  gitGraphShowTrustRepoConfigDialog: dialogs.gitGraphShowTrustRepoConfigDialog,
};

/** The values of the file's top-level consts that other files read (GIT_GRAPH_DIALOG_DEFAULTS, the session's Always Accept map). */
export const GIT_GRAPH_DIALOGS_VALUES = {
  GIT_GRAPH_DIALOG_DEFAULTS: dialogs.GIT_GRAPH_DIALOG_DEFAULTS,
  gitGraphCheckoutAlwaysAccept: dialogs.gitGraphCheckoutAlwaysAccept,
};

/** git-graph-dialogs.js's globals: every gitGraph*Dialog and helper, and the two consts. */
export function installGitGraphDialogs(target: Record<string, unknown> = pageWindow()): void {
  Object.assign(target, GIT_GRAPH_DIALOGS_GLOBALS, GIT_GRAPH_DIALOGS_VALUES);
}
