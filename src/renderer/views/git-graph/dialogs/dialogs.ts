// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dialogs for the Git Graph tab: one gitGraphShow*Dialog per context-menu
// action that needs a field or a confirmation before running, plus one extra
// (Reset File to this Revision...) that the commit-details file menu needs.
//
// Every gitGraphShow*Dialog(params) function returns a Promise that resolves
// to the action's result object on success, or null if the user cancelled
// (Escape or the Cancel button). Each one, on its primary action, calls
// window.api.runGitGraphAction(projectId, folderPath, actionId, params) with
// exactly the whitelisted action's id and params, surfaces git's own stderr
// inline on failure (never a raw alert popup: the dialog stays open so the
// user can fix a field and retry), and calls the view-supplied `refresh`
// callback after a successful mutation. Built on the app's form dialog
// (ui/form-dialog.ts): a click on the backdrop does nothing, Escape and Cancel
// are the only ways out besides the primary button.
//
// `params` shared across every dialog:
//   projectId, folderPath   repo identity
//   refresh: () => void      called once after a successful mutating call
//   defaults: {...}          this dialog's slice of GlobalPrefs.dialogDefaults;
//                            falls back to GIT_GRAPH_DIALOG_DEFAULTS when omitted
//   spaceSubstitution: 'none'|'hyphen'|'underscore'   GlobalPrefs.dialogDefaults
//                            .referenceInputSpaceSubstitution; falls back to 'none'
// The dialogs of the actions are the forms of shared/src/git-graph-forms.ts,
// git-graph-ref-forms.ts and git-graph-tree-forms.ts (their fields, words and
// what they run), which the phone app and the terminal show too.
//
// The legacy script is gone: installGitGraphDialogs (island.ts) publishes every
// function under its old global name for the pages that still call them.
import { type DialogContext, type RemoteRef, gitGraphFieldText, gitGraphFieldCheckbox, gitGraphFieldSelect, gitGraphOpenDialog, control } from './dialog-core';

export {
  GIT_GRAPH_DIALOG_DEFAULTS,
  gitGraphDefaultsFor,
  gitGraphCheckoutAlwaysAccept,
  gitGraphCheckoutAlwaysAcceptKey,
  gitGraphSubstituteSpaces,
  gitGraphValidateRefName,
  gitGraphValidateRemoteName,
  gitGraphConfirmDestructive,
  gitGraphRunDialogAction,
  gitGraphRunDialogActionMulti,
  gitGraphFieldText,
  gitGraphFieldTextarea,
  gitGraphFieldCheckbox,
  gitGraphFieldSelect,
  gitGraphFieldRemoteList,
  gitGraphOpenDialog,
} from './dialog-core';
export { gitGraphShowTagDetailsDialog } from './tag-dialogs';
export {
  gitGraphShowAddTagDialog,
  gitGraphShowCreateBranchDialog,
  gitGraphShowCheckoutCommitDialog,
  gitGraphShowCherryPickDialog,
  gitGraphShowRevertDialog,
  gitGraphShowDropCommitDialog,
  gitGraphShowResetFileToRevisionDialog,
  gitGraphShowMergeDialog,
  gitGraphShowRebaseDialog,
  gitGraphShowResetToCommitDialog,
  gitGraphShowStashPushDialog,
  gitGraphShowResetUncommittedDialog,
  gitGraphShowCleanUntrackedDialog,
  gitGraphShowApplyStashDialog,
  gitGraphShowStashCreateBranchDialog,
  gitGraphShowPopStashDialog,
  gitGraphShowDropStashDialog,
  gitGraphShowRenameBranchDialog,
  gitGraphShowDeleteBranchDialog,
  gitGraphShowPushBranchDialog,
  gitGraphShowCheckoutRemoteBranchDialog,
  gitGraphShowDeleteRemoteBranchDialog,
  gitGraphShowFetchIntoLocalBranchDialog,
  gitGraphShowPullBranchDialog,
  gitGraphShowDeleteTagDialog,
  gitGraphShowPushTagDialog,
} from './action-dialogs';
export { gitGraphShowAddRemoteDialog, gitGraphShowEditRemoteDialog, gitGraphShowDeleteRemoteDialog, gitGraphShowFetchRemoteDialog, gitGraphDiffUserDetailsField, gitGraphShowUserDetailsDialog } from './settings-widget-dialogs';
export { gitGraphSummarizeTrustFields, gitGraphShowTrustRepoConfigDialog } from './trust-dialog';

// --- Repository Settings Widget: Issue Linking ---
//
// Pure configuration: unlike the dialogs that act on git, this one never calls
// runGitGraphAction: it just resolves the new { regex, url, useGlobally }
// value for the caller to persist via setGitGraphRepoConfig (and, when
// "Use Globally" is checked, mirror into GlobalPrefs, also the caller's
// job, not this dialog's).

/**
 * Auto-prefill: a best-effort guess at a repository's issue-tracker
 * convention from a sample of recent commit subjects, used only to suggest
 * a starting Issue Regex when the repo doesn't already have one: it never
 * overwrites an existing value.
 */
export function gitGraphGuessIssueRegex(sampleSubjects?: string[] | null): string {
  const subjects = sampleSubjects || [];
  if (subjects.some((s) => /#\d+/.test(s))) return '#(\\d+)';
  for (const subject of subjects) {
    if (/\b[A-Z][A-Z0-9]+-\d+\b/.test(subject)) return '([A-Z][A-Z0-9]+-\\d+)';
  }
  return '';
}

export interface IssueLinkingValue {
  regex?: string | null;
  url?: string | null;
  useGlobally?: boolean;
}

export function gitGraphShowIssueLinkingDialog(ctx: DialogContext & { sampleSubjects?: string[] }, current?: IssueLinkingValue | null): Promise<{ regex: string | null; url: string | null; useGlobally: boolean } | null> {
  const existing = current || {};
  const suggestedRegex = existing.regex || gitGraphGuessIssueRegex(ctx.sampleSubjects);
  return new Promise((resolve) => {
    const bodyHtml = `
      ${gitGraphFieldText('gg-issuelinking-regex', 'Issue Regex', suggestedRegex, '#(\\d+)')}
      ${gitGraphFieldText('gg-issuelinking-url', 'Issue URL', existing.url || '', 'https://example.com/issues/$1')}
      ${gitGraphFieldCheckbox('gg-issuelinking-global', 'Use Globally', !!existing.useGlobally, 'Apply this repository’s Issue Regex/URL as the default for every repository that has no override of its own.')}
    `;
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Issue Linking',
      bodyHtml,
      primaryLabel: 'Save',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-issuelinking-regex',
    });
    function submit() {
      const regex = control(dialog, '#gg-issuelinking-regex').value.trim();
      const url = control(dialog, '#gg-issuelinking-url').value.trim();
      const useGlobally = control(dialog, '#gg-issuelinking-global').checked;
      if (regex) {
        try {
          // eslint-disable-next-line security/detect-non-literal-regexp -- compiled only to say whether the Issue Regex the user typed is one
          new RegExp(regex);
        } catch {
          showError('Issue Regex is not a valid regular expression.');
          return;
        }
      }
      close();
      resolve({ regex: regex || null, url: url || null, useGlobally });
    }
  });
}

// --- Repository Settings Widget: Pull Request Creation configuration ---
//
// Also pure configuration, like Issue Linking above: resolves the new
// RepoConfig.pullRequestProvider value ({kind, name?, templateUrl?,
// sourceRemote?, destRemote?, destBranch?}: the exact shape
// gitGraphResolvePullRequestUrl() in git-graph-menus.js reads at invocation
// time) for the caller to persist. Source Branch is deliberately not part
// of this stored shape: it's usually pre-filled from the branch that was
// right-clicked, so it's supplied at Create-Pull-Request time, not configured
// here. `ctx.customProviders` is GlobalPrefs.customPullRequestProviders,
// the catalogue a Custom selection is drawn from.

export interface CustomProvider {
  name: string;
  templateUrl?: string;
}
export interface PullRequestProviderConfig {
  kind?: string;
  name?: string;
  templateUrl?: string | undefined;
  sourceRemote?: string | undefined;
  destRemote?: string | undefined;
  destBranch?: string;
}
export interface PullRequestConfigContext extends DialogContext {
  remotes?: RemoteRef[];
  customProviders?: CustomProvider[];
  defaultBranch?: string;
}

/** The fields of Pull Request Creation, filled with what is configured now. */
function pullRequestConfigBody(ctx: PullRequestConfigContext, existing: PullRequestProviderConfig, customProviders: CustomProvider[]): string {
  const remotes = ctx.remotes || [];
  const remoteOptions = remotes.map((r) => ({ value: r.name, label: r.name }));
  // A leading placeholder option (empty value) so "Custom" with nothing yet
  // picked is a real, distinguishable state rather than silently defaulting
  // to whichever custom provider happens to be listed first.
  const customOptions = [{ value: '', label: 'Select a custom provider…' }, ...customProviders.map((p) => ({ value: p.name, label: p.name }))];
  const defaultRemote = (remotes[0] && remotes[0].name) || '';
  return `
      ${gitGraphFieldSelect(
        'gg-prconfig-provider',
        'Provider',
        [
          { value: 'github', label: 'GitHub' },
          { value: 'gitlab', label: 'GitLab' },
          { value: 'bitbucket', label: 'Bitbucket' },
          { value: 'custom', label: 'Custom' },
        ],
        existing.kind || 'github',
      )}
      <div class="gg-prconfig-custom" hidden>${gitGraphFieldSelect('gg-prconfig-customname', 'Custom Provider', customOptions, existing.name || '')}</div>
      ${gitGraphFieldSelect('gg-prconfig-sourceremote', 'Source Remote', remoteOptions, existing.sourceRemote || defaultRemote)}
      ${gitGraphFieldSelect('gg-prconfig-destremote', 'Destination Remote', remoteOptions, existing.destRemote || defaultRemote)}
      ${gitGraphFieldText('gg-prconfig-destbranch', 'Destination Branch', existing.destBranch || ctx.defaultBranch || 'main')}
    `;
}

/** What the dialog's fields configure, or null once why they cannot is shown. */
function readPullRequestConfig(dialog: HTMLElement, kind: string, customProviders: CustomProvider[], showError: (message: string) => void): PullRequestProviderConfig | null {
  const destBranch = control(dialog, '#gg-prconfig-destbranch').value.trim();
  const sourceRemote = control(dialog, '#gg-prconfig-sourceremote').value || undefined;
  const destRemote = control(dialog, '#gg-prconfig-destremote').value || undefined;
  if (!destBranch) {
    showError('Destination Branch is required.');
    return null;
  }
  const result: PullRequestProviderConfig = { kind, sourceRemote, destRemote, destBranch };
  if (kind === 'custom') {
    const name = control(dialog, '#gg-prconfig-customname').value;
    const match = customProviders.find((p) => p.name === name);
    if (!match) {
      showError('Select a custom provider (configured under Custom Pull Request Providers).');
      return null;
    }
    result.name = match.name;
    result.templateUrl = match.templateUrl;
  }
  return result;
}

export function gitGraphShowPullRequestConfigDialog(ctx: PullRequestConfigContext, current?: PullRequestProviderConfig | null): Promise<PullRequestProviderConfig | null> {
  const existing = current || {};
  const customProviders = ctx.customProviders || [];
  return new Promise((resolve) => {
    const { dialog, close, showError } = gitGraphOpenDialog({
      title: 'Pull Request Creation',
      bodyHtml: pullRequestConfigBody(ctx, existing, customProviders),
      primaryLabel: 'Save',
      onCancel: () => resolve(null),
      onSubmit: () => submit(),
      focusSelector: '#gg-prconfig-provider',
    });
    const providerSelect = control(dialog, '#gg-prconfig-provider');
    const customBox = control(dialog, '.gg-prconfig-custom');
    function syncProvider() {
      customBox.hidden = providerSelect.value !== 'custom';
    }
    providerSelect.onchange = syncProvider;
    syncProvider();

    function submit() {
      const result = readPullRequestConfig(dialog, providerSelect.value, customProviders, showError);
      if (!result) return;
      close();
      resolve(result);
    }
  });
}
