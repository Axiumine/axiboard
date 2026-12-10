// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the Git Graph dialogs goldens (testing/golden/r12b/__goldens__/dialogs-*.json):
// each opens one dialog, drives it (typing, checking, clicking, keys, the
// confirmation) against a window.api that records its calls, and records the
// dialog's normalized HTML after every step, the focus, the calls, the
// refresh callbacks and how the dialog's promise ended. The same scenarios ran
// against the legacy file to make the goldens.
/// <reference types="node" />
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const golden = require('../../../../../testing/golden/index.js');

export const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r12b/__goldens__');

/** What a test gets of the dialogs module: its functions and constants by their global names. */
export type Dialogs = Record<string, unknown>;

export interface Ctx {
  /** Things the scenario's callbacks recorded. */
  log: unknown[];
  /** The params every dialog shares (projectId, folderPath, refresh), plus `more`. */
  params(more?: Record<string, unknown>): Record<string, unknown>;
}

export type Responder = ((params: unknown, n: number) => unknown) | Record<string, unknown> | null;

export type Step =
  | { type: [selector: string, text: string] }
  | { check: [selector: string, checked: boolean] }
  | { select: [selector: string, value: string] }
  | { click: string }
  | { key: string; target?: string; init?: KeyboardEventInit }
  | { confirm: boolean }
  | { release: true }
  | { flush: true };

export interface Scenario {
  open(d: Dialogs, ctx: Ctx): unknown;
  /** window.api.runGitGraphAction results by action id; a function gets (params, call number of that action). */
  responses?: Record<string, Responder>;
  steps?: Step[];
}

const REMOTES = [{ name: 'origin' }, { name: 'backup' }];

const call = (d: Dialogs, name: string, ...args: unknown[]): unknown => {
  const fn = d[name];
  if (typeof fn !== 'function') throw new Error(`no ${name}`);
  return (fn as (...a: unknown[]) => unknown)(...args);
};
const show = (name: string, more: Record<string, unknown> = {}) => (d: Dialogs, ctx: Ctx) => call(d, name, ctx.params(more));
const showWith = (name: string, more: Record<string, unknown>, ...rest: unknown[]) => (d: Dialogs, ctx: Ctx) => call(d, name, ctx.params(more), ...rest);

const PRIMARY = '.gg-dialog-primary';
const CANCEL = '.gg-dialog-cancel';
const primary: Step = { click: PRIMARY };

export const SCENARIOS: Record<string, Scenario> = {
  // --- Add Tag ---
  'addtag-open': { open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', commitShortHash: 'abc1', suggestedName: 'v1', remotes: [{ name: 'origin' }] }) },
  'addtag-annotated': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', commitShortHash: 'abc1', spaceSubstitution: 'hyphen' }),
    steps: [{ select: ['#gg-addtag-type', 'annotated'] }, { type: ['#gg-addtag-name', ' v 1 beta '] }, { type: ['#gg-addtag-message', 'Release one'] }, primary],
  },
  'addtag-push-remotes': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', commitShortHash: 'abc1', remotes: REMOTES }),
    steps: [{ type: ['#gg-addtag-name', 'v2'] }, { check: ['#gg-addtag-push', true] }, { check: ['.gg-addtag-remote[value="backup"]', false] }, primary],
  },
  'addtag-push-single-remote': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', remotes: [{ name: 'upstream' }] }),
    steps: [{ type: ['#gg-addtag-name', 'v3'] }, { check: ['#gg-addtag-push', true] }, primary],
  },
  'addtag-push-none-selected': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', remotes: REMOTES }),
    steps: [{ type: ['#gg-addtag-name', 'v4'] }, { check: ['#gg-addtag-push', true] }, { check: ['.gg-addtag-remote[value="origin"]', false] }, { check: ['.gg-addtag-remote[value="backup"]', false] }, primary],
  },
  'addtag-defaults': { open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', remotes: REMOTES, defaults: { type: 'annotated', pushToRemote: true } }) },
  'addtag-invalid': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }),
    steps: [primary, { type: ['#gg-addtag-name', 'a..b'] }, primary],
  },
  'addtag-replace': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }),
    responses: { addTag: (_p, n) => (n === 1 ? { error: 'tag v1 already exists' } : { ok: true, n }) },
    steps: [{ type: ['#gg-addtag-name', 'v1'] }, primary, { confirm: true }],
  },
  'addtag-replace-declined': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }),
    responses: { addTag: { error: 'tag v1 already exists' } },
    steps: [{ type: ['#gg-addtag-name', 'v1'] }, primary, { confirm: false }],
  },
  'addtag-replace-delete-fails': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }),
    responses: { addTag: { error: 'tag v1 already exists' }, deleteTag: { error: 'cannot delete' } },
    steps: [{ type: ['#gg-addtag-name', 'v1'] }, primary, { confirm: true }],
  },
  'addtag-push-fails-retry': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123', remotes: [{ name: 'origin' }] }),
    responses: { pushTag: (_p, n) => (n === 1 ? { error: 'remote said no' } : { ok: true }) },
    steps: [{ type: ['#gg-addtag-name', 'v5'] }, { check: ['#gg-addtag-push', true] }, primary, primary],
  },
  'addtag-escape': { open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }), steps: [{ key: 'Escape' }] },

  // --- Create Branch ---
  'createbranch-submit': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123', spaceSubstitution: 'underscore' }),
    steps: [{ type: ['#gg-createbranch-name', ' my new branch '] }, { check: ['#gg-createbranch-checkout', true] }, primary],
  },
  'createbranch-invalid': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }),
    steps: [primary, { type: ['#gg-createbranch-name', '-bad'] }, primary],
  },
  'createbranch-replace': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }),
    responses: { createBranch: (_p, n) => (n === 1 ? { error: 'a branch named x already exists' } : { ok: true }) },
    steps: [{ type: ['#gg-createbranch-name', 'x'] }, primary, { confirm: true }],
  },
  'createbranch-error': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }),
    responses: { createBranch: { error: 'git said: nope' } },
    steps: [{ type: ['#gg-createbranch-name', 'x'] }, primary, primary],
  },
  'createbranch-no-response': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }),
    responses: { createBranch: null },
    steps: [{ type: ['#gg-createbranch-name', 'x'] }, primary],
  },
  'createbranch-cancel-button': { open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }), steps: [{ click: CANCEL }] },

  // --- Checkout Commit ---
  'checkoutcommit-open': { open: show('gitGraphShowCheckoutCommitDialog', { commitHash: 'abc123', commitShortHash: 'abc1' }), steps: [primary] },
  'checkoutcommit-always': {
    open: (d, ctx) => {
      const first = call(d, 'gitGraphShowCheckoutCommitDialog', ctx.params({ commitHash: 'abc123', commitShortHash: 'abc1' }));
      ctx.log.push('first opened');
      void (first as Promise<unknown>).then(() => {
        const second = call(d, 'gitGraphShowCheckoutCommitDialog', ctx.params({ commitHash: 'def456' }));
        ctx.log.push(['second returned', second instanceof Promise]);
        void (second as Promise<unknown>).then(result => ctx.log.push(['second result', result]));
      });
      return first;
    },
    steps: [{ check: ['#gg-checkoutcommit-always', true] }, primary, { flush: true }],
  },
  'checkoutcommit-error': {
    open: show('gitGraphShowCheckoutCommitDialog', { commitHash: 'abc123' }),
    responses: { checkoutCommit: { error: 'your changes would be overwritten' } },
    steps: [{ check: ['#gg-checkoutcommit-always', true] }, primary],
  },

  // --- Cherry Pick and Revert ---
  'cherrypick-single': { open: show('gitGraphShowCherryPickDialog', { commitHash: 'abc123', commitShortHash: 'abc1', parents: ['p1'] }), steps: [primary] },
  'cherrypick-merge': {
    open: show('gitGraphShowCherryPickDialog', { commitHash: 'abc123', commitShortHash: 'abc1', parents: ['1111111122', '2222222233'], defaults: { recordOrigin: true } }),
    steps: [{ select: ['#gg-cherrypick-parent', '2'] }, { check: ['#gg-cherrypick-nocommit', true] }, primary],
  },
  'revert-single': { open: show('gitGraphShowRevertDialog', { commitHash: 'abc123', commitShortHash: 'abc1' }), steps: [primary] },
  'revert-merge': {
    open: show('gitGraphShowRevertDialog', { commitHash: 'abc123', parents: ['aaaaaaaaaa', 'bbbbbbbbbb', null] }),
    steps: [{ select: ['#gg-revert-parent', '3'] }, primary],
  },
  'revert-error': {
    open: show('gitGraphShowRevertDialog', { commitHash: 'abc123' }),
    responses: { revert: { error: 'revert failed <b>' } },
    steps: [primary],
  },

  // --- Drop Commit ---
  'dropcommit-submit': { open: show('gitGraphShowDropCommitDialog', { commitHash: 'abc123', commitShortHash: '<abc>' }), steps: [primary] },

  // --- Merge, Rebase, Reset ---
  'merge-squash': {
    open: show('gitGraphShowMergeDialog', { currentBranch: 'main', ref: 'feature', refType: 'branch' }),
    steps: [{ check: ['#gg-merge-squash', true] }, { select: ['#gg-merge-squashformat', 'git-squash-msg'] }, { check: ['#gg-merge-noff', false] }, { check: ['#gg-merge-nocommit', true] }, primary],
  },
  'merge-no-branch': { open: show('gitGraphShowMergeDialog', { ref: 'abc123' }), steps: [primary] },
  'merge-error': {
    open: show('gitGraphShowMergeDialog', { currentBranch: 'main', ref: 'feature' }),
    responses: { merge: { error: 'CONFLICT' } },
    steps: [primary],
  },
  'rebase-plain': {
    open: show('gitGraphShowRebaseDialog', { currentBranch: 'main', upstream: 'feature', upstreamLabel: 'feature (label)', upstreamRefType: 'branch', remote: 'origin' }),
    steps: [{ check: ['#gg-rebase-ignoredate', false] }, primary],
  },
  'rebase-interactive': {
    open: (d, ctx) => call(d, 'gitGraphShowRebaseDialog', ctx.params({ upstream: 'abc123', onInteractiveRebase: (r: unknown) => ctx.log.push(['interactive', r]) })),
    responses: { rebaseInteractive: { ok: true, command: 'git rebase -i abc123' } },
    steps: [{ check: ['#gg-rebase-interactive', true] }, primary],
  },
  'rebase-interactive-error': {
    open: show('gitGraphShowRebaseDialog', { upstream: 'abc123' }),
    responses: { rebaseInteractive: { error: 'no terminal' } },
    steps: [{ check: ['#gg-rebase-interactive', true] }, primary],
  },
  'resettocommit-soft': {
    open: show('gitGraphShowResetToCommitDialog', { commitHash: 'abc123', currentBranch: 'main' }),
    steps: [{ select: ['#gg-resettocommit-mode', 'soft'] }, primary],
  },
  'resettocommit-hard-declined': {
    open: show('gitGraphShowResetToCommitDialog', { commitHash: 'abc123', defaults: { mode: 'hard' } }),
    steps: [primary, { confirm: false }],
  },
  'resettocommit-hard-confirmed': {
    open: show('gitGraphShowResetToCommitDialog', { commitHash: 'abc123' }),
    steps: [{ select: ['#gg-resettocommit-mode', 'hard'] }, primary, { confirm: true }],
  },

  // --- Stash, reset uncommitted, clean ---
  'stashpush-submit': {
    open: show('gitGraphShowStashPushDialog'),
    steps: [{ type: ['#gg-stashpush-message', '  wip  '] }, { check: ['#gg-stashpush-untracked', false] }, primary],
  },
  'resetuncommitted-mixed': { open: show('gitGraphShowResetUncommittedDialog'), steps: [primary] },
  'resetuncommitted-hard': {
    open: show('gitGraphShowResetUncommittedDialog'),
    steps: [{ select: ['#gg-resetuncommitted-mode', 'hard'] }, primary, { confirm: true }],
  },
  'resetuncommitted-hard-declined': {
    open: show('gitGraphShowResetUncommittedDialog', { defaults: { mode: 'hard' } }),
    steps: [primary, { confirm: false }],
  },
  'cleanuntracked-declined': { open: show('gitGraphShowCleanUntrackedDialog'), steps: [primary, { confirm: false }] },
  'cleanuntracked-confirmed': {
    open: show('gitGraphShowCleanUntrackedDialog'),
    steps: [{ check: ['#gg-clean-dirs', true] }, primary, { confirm: true }],
  },
  'cleanuntracked-escape-confirm': { open: show('gitGraphShowCleanUntrackedDialog'), steps: [primary, { key: 'Escape' }] },

  // --- Branches ---
  'renamebranch-submit': {
    open: show('gitGraphShowRenameBranchDialog', { oldName: 'old-name', spaceSubstitution: 'hyphen' }),
    steps: [{ type: ['#gg-renamebranch-name', 'new name'] }, primary],
  },
  'renamebranch-invalid': {
    open: show('gitGraphShowRenameBranchDialog', { oldName: 'old-name' }),
    steps: [{ type: ['#gg-renamebranch-name', 'bad name.lock'] }, primary, { type: ['#gg-renamebranch-name', ''] }, primary],
  },
  'deletebranch-plain': { open: show('gitGraphShowDeleteBranchDialog', { name: 'feature' }), steps: [primary] },
  'deletebranch-remotes': {
    open: show('gitGraphShowDeleteBranchDialog', { name: 'feature', remoteMatches: REMOTES }),
    steps: [{ check: ['#gg-deletebranch-alsoremote', true] }, { check: ['.gg-deletebranch-remote[value="origin"]', true] }, primary],
  },
  'deletebranch-not-merged': {
    open: show('gitGraphShowDeleteBranchDialog', { name: 'feature' }),
    responses: { deleteBranch: (p, n) => (n === 1 ? { error: 'The branch is not fully merged' } : { ok: true, p }) },
    steps: [primary, { confirm: true }],
  },
  'deletebranch-not-merged-declined': {
    open: show('gitGraphShowDeleteBranchDialog', { name: 'feature' }),
    responses: { deleteBranch: { error: 'The branch is not fully merged' } },
    steps: [primary, { confirm: false }],
  },
  'deletebranch-forced-error': {
    open: show('gitGraphShowDeleteBranchDialog', { name: 'feature' }),
    responses: { deleteBranch: { error: 'The branch is not fully merged' } },
    steps: [{ check: ['#gg-deletebranch-force', true] }, primary],
  },
  'pushbranch-default': { open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: REMOTES }), steps: [{ select: ['#gg-pushbranch-force', 'lease'] }, primary] },
  'pushbranch-default-remote': {
    open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: [{ name: 'a' }, { name: 'b' }], defaultRemote: 'b' }),
    steps: [{ check: ['#gg-pushbranch-upstream', false] }, primary],
  },
  'pushbranch-none-selected': {
    open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: REMOTES }),
    steps: [{ check: ['.gg-pushbranch-remote[value="origin"]', false] }, primary],
  },
  'pushbranch-partial-failure': {
    open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: REMOTES }),
    responses: { pushBranch: (_p, n) => (n === 1 ? { ok: true } : { error: 'rejected' }) },
    steps: [{ check: ['.gg-pushbranch-remote[value="backup"]', true] }, primary],
  },
  'pushbranch-no-remotes': { open: show('gitGraphShowPushBranchDialog', { name: 'feature' }), steps: [primary] },
  'pushbranch-busy': {
    open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: [{ name: 'origin' }] }),
    responses: { pushBranch: () => new Promise(() => undefined) },
    steps: [primary, { key: 'Escape' }, { click: CANCEL }, { key: 'Enter' }],
  },
  'pushbranch-busy-released': {
    open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: [{ name: 'origin' }] }),
    responses: { pushBranch: { error: 'late failure' } },
    steps: [primary, { release: true }],
  },
  'checkoutremote-submit': {
    open: show('gitGraphShowCheckoutRemoteBranchDialog', { remote: 'origin', shortName: 'feature' }),
    steps: [{ type: ['#gg-checkoutremote-name', 'local-feature'] }, primary],
  },
  'checkoutremote-invalid': {
    open: show('gitGraphShowCheckoutRemoteBranchDialog', { remote: 'origin', shortName: 'feature' }),
    steps: [{ type: ['#gg-checkoutremote-name', 'a b'] }, primary],
  },
  'deleteremotebranch-submit': { open: show('gitGraphShowDeleteRemoteBranchDialog', { remote: 'origin', shortName: 'feat<x>' }), steps: [primary] },
  'fetchlocal-submit': {
    open: show('gitGraphShowFetchIntoLocalBranchDialog', { remote: 'origin', shortName: 'feature', localName: 'feature' }),
    steps: [{ check: ['#gg-fetchlocal-force', true] }, primary],
  },
  'pull-squash': {
    open: show('gitGraphShowPullBranchDialog', { remote: 'origin', shortName: 'feature', currentBranch: 'main' }),
    steps: [{ check: ['#gg-pull-squash', true] }, { select: ['#gg-pull-squashformat', 'git-squash-msg'] }, { check: ['#gg-pull-noff', true] }, primary],
  },

  // --- Tags ---
  'tagdetails-full': {
    open: show('gitGraphShowTagDetailsDialog', { tag: { name: 'v1', tagger: 'Ada <Lovelace>', email: 'ada@example.com', date: '2024-01-02', objectHash: 'o1', commitHash: 'c1', message: 'Line <b>one</b>\nLine two' } }),
    steps: [primary],
  },
  'tagdetails-empty': { open: show('gitGraphShowTagDetailsDialog'), steps: [{ key: 'Escape' }] },
  'deletetag-plain': { open: show('gitGraphShowDeleteTagDialog', { name: 'v1' }), steps: [primary] },
  'deletetag-remotes': {
    open: show('gitGraphShowDeleteTagDialog', { name: 'v1', remoteMatches: REMOTES }),
    steps: [{ check: ['#gg-deletetag-alsoremote', true] }, { check: ['.gg-deletetag-remote[value="backup"]', true] }, primary],
  },
  'pushtag-submit': { open: show('gitGraphShowPushTagDialog', { name: 'v1', remotes: REMOTES }), steps: [{ check: ['.gg-pushtag-remote[value="backup"]', true] }, primary] },
  'pushtag-none': { open: show('gitGraphShowPushTagDialog', { name: 'v1', remotes: REMOTES }), steps: [{ check: ['.gg-pushtag-remote[value="origin"]', false] }, primary] },
  'pushtag-error': {
    open: show('gitGraphShowPushTagDialog', { name: 'v1', remotes: REMOTES, defaultRemote: 'backup' }),
    responses: { pushTag: { error: 'denied' } },
    steps: [primary],
  },

  // --- Stashes ---
  'applystash-submit': { open: show('gitGraphShowApplyStashDialog', { stashRef: 'stash@{0}', stashLabel: 'wip "x"' }), steps: [{ check: ['#gg-applystash-index', true] }, primary] },
  'stashbranch-submit': {
    open: show('gitGraphShowStashCreateBranchDialog', { stashRef: 'stash@{1}' }),
    steps: [primary, { type: ['#gg-stashbranch-name', 'from-stash'] }, primary],
  },
  'popstash-submit': { open: show('gitGraphShowPopStashDialog', { stashRef: 'stash@{0}' }), steps: [primary] },
  'dropstash-submit': { open: show('gitGraphShowDropStashDialog', { stashRef: 'stash@{0}', stashLabel: 'a<b>' }), steps: [primary] },
  'dropstash-no-label': { open: show('gitGraphShowDropStashDialog', { stashRef: 'stash@{0}' }), steps: [{ click: CANCEL }] },

  // --- Remotes ---
  'addremote-submit': {
    open: (d, ctx) => call(d, 'gitGraphShowAddRemoteDialog', ctx.params()),
    steps: [primary, { type: ['#gg-addremote-name', '-bad'] }, primary, { type: ['#gg-addremote-name', 'up stream'] }, primary, { type: ['#gg-addremote-name', 'upstream'] }, primary, { type: ['#gg-addremote-url', ' https://example.com/u/r.git '] }, primary],
  },
  'editremote-submit': {
    open: (d, ctx) => call(d, 'gitGraphShowEditRemoteDialog', ctx.params(), { name: 'origin', url: 'https://example.com/a.git' }),
    steps: [{ type: ['#gg-editremote-name', 'origin2'] }, { type: ['#gg-editremote-url', ''] }, primary, { type: ['#gg-editremote-url', 'https://example.com/b.git'] }, primary],
  },
  'editremote-no-remote': { open: (d, ctx) => call(d, 'gitGraphShowEditRemoteDialog', ctx.params()), steps: [{ key: 'Escape' }] },
  'deleteremote-submit': { open: (d, ctx) => call(d, 'gitGraphShowDeleteRemoteDialog', ctx.params(), { name: 'orig<in>' }), steps: [primary] },
  'fetchremote-submit': {
    open: (d, ctx) => call(d, 'gitGraphShowFetchRemoteDialog', ctx.params({ defaults: { prune: true } }), { name: 'origin' }),
    steps: [{ check: ['#gg-fetchremote-prunetags', true] }, primary],
  },

  // --- User details ---
  'userdetails-open': {
    open: (d, ctx) => call(d, 'gitGraphShowUserDetailsDialog', ctx.params(), { local: { name: 'Local', email: null }, global: { name: 'Global', email: 'g@example.com' } }),
  },
  'userdetails-unchanged': {
    open: (d, ctx) => call(d, 'gitGraphShowUserDetailsDialog', ctx.params(), { local: { name: 'Local', email: 'l@example.com' }, global: { name: 'Global', email: 'g@example.com' } }),
    steps: [primary],
  },
  'userdetails-local': {
    open: (d, ctx) => call(d, 'gitGraphShowUserDetailsDialog', ctx.params(), { local: { name: 'Local', email: 'l@example.com' }, global: { name: 'Global', email: 'g@example.com' } }),
    steps: [{ type: ['#gg-userdetails-local-name', ''] }, { type: ['#gg-userdetails-local-email', 'new@example.com'] }, primary],
  },
  'userdetails-both': {
    open: (d, ctx) => call(d, 'gitGraphShowUserDetailsDialog', ctx.params(), null),
    steps: [{ type: ['#gg-userdetails-local-name', 'L'] }, { type: ['#gg-userdetails-global-email', 'g@example.com'] }, primary],
  },
  'userdetails-local-error': {
    open: (d, ctx) => call(d, 'gitGraphShowUserDetailsDialog', ctx.params(), null),
    responses: { setUserDetails: (p, n) => (n === 1 ? { error: 'cannot write local' } : { ok: true }) },
    steps: [{ type: ['#gg-userdetails-local-name', 'L'] }, { type: ['#gg-userdetails-global-name', 'G'] }, primary],
  },

  // --- Issue linking and Pull Request creation (pure configuration) ---
  'issuelinking-guess': {
    open: (d, ctx) => call(d, 'gitGraphShowIssueLinkingDialog', ctx.params({ sampleSubjects: ['Fix PROJ-12 crash', 'x'] }), null),
    steps: [primary],
  },
  'issuelinking-existing': {
    open: (d, ctx) => call(d, 'gitGraphShowIssueLinkingDialog', ctx.params({ sampleSubjects: ['Fix #5'] }), { regex: 'JIRA-(\\d+)', url: 'https://example.com/$1', useGlobally: true }),
    steps: [primary],
  },
  'issuelinking-invalid': {
    open: (d, ctx) => call(d, 'gitGraphShowIssueLinkingDialog', ctx.params(), {}),
    steps: [{ type: ['#gg-issuelinking-regex', '(unclosed'] }, primary, { type: ['#gg-issuelinking-regex', ''] }, { check: ['#gg-issuelinking-global', true] }, primary],
  },
  'issuelinking-cancel': { open: (d, ctx) => call(d, 'gitGraphShowIssueLinkingDialog', ctx.params(), {}), steps: [{ click: CANCEL }] },
  'prconfig-open': {
    open: (d, ctx) => call(d, 'gitGraphShowPullRequestConfigDialog', ctx.params({ remotes: REMOTES, customProviders: [{ name: 'Acme', templateUrl: 'https://example.com/pr' }], defaultBranch: 'develop' }), null),
    steps: [primary],
  },
  'prconfig-custom': {
    open: (d, ctx) => call(d, 'gitGraphShowPullRequestConfigDialog', ctx.params({ remotes: REMOTES, customProviders: [{ name: 'Acme', templateUrl: 'https://example.com/pr' }] }), { kind: 'github', destRemote: 'backup', destBranch: 'main' }),
    steps: [{ select: ['#gg-prconfig-provider', 'custom'] }, primary, { select: ['#gg-prconfig-customname', 'Acme'] }, primary],
  },
  'prconfig-existing-custom': {
    open: (d, ctx) => call(d, 'gitGraphShowPullRequestConfigDialog', ctx.params({ remotes: REMOTES, customProviders: [{ name: 'Acme', templateUrl: 'https://example.com/pr' }] }), { kind: 'custom', name: 'Acme', sourceRemote: 'origin', destRemote: 'backup', destBranch: 'dev' }),
    steps: [{ type: ['#gg-prconfig-destbranch', ''] }, primary, { type: ['#gg-prconfig-destbranch', 'dev2'] }, primary],
  },
  'prconfig-no-remotes': {
    open: (d, ctx) => call(d, 'gitGraphShowPullRequestConfigDialog', ctx.params(), undefined),
    steps: [{ select: ['#gg-prconfig-provider', 'gitlab'] }, primary],
  },
  'trust-trusted': {
    open: (d, ctx) => call(d, 'gitGraphShowTrustRepoConfigDialog', ctx.params(), { customDisplayName: 'My <Repo>', issueLinking: { regex: '#(\\d+)', url: null }, pullRequestProvider: { kind: 'github' } }),
    steps: [primary],
  },
  'trust-not-now': { open: (d, ctx) => call(d, 'gitGraphShowTrustRepoConfigDialog', ctx.params(), {}), steps: [{ click: CANCEL }] },
  'trust-escape': { open: (d, ctx) => call(d, 'gitGraphShowTrustRepoConfigDialog', ctx.params(), null), steps: [{ key: 'Escape' }] },
  'resetfile-submit': {
    open: show('gitGraphShowResetFileToRevisionDialog', { commitHash: 'abc123def', commitShortHash: 'abc123d', relativePath: 'src/<a>.ts' }),
    steps: [primary],
  },
  'resetfile-hash-fallback': { open: show('gitGraphShowResetFileToRevisionDialog', { commitHash: 'abc123def', relativePath: 'a.ts' }), steps: [{ click: CANCEL }] },

  // --- Keys and the scaffold ---
  'keys-enter-submits': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }),
    steps: [{ type: ['#gg-createbranch-name', 'k'] }, { key: 'Enter', target: '#gg-createbranch-name' }],
  },
  'keys-ime-enter': {
    open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }),
    steps: [{ type: ['#gg-createbranch-name', 'k'] }, { key: 'Enter', init: { isComposing: true } }, { key: 'Enter', init: { keyCode: 229 } }, { key: 'Enter' }],
  },
  'keys-enter-textarea': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }),
    steps: [{ type: ['#gg-addtag-name', 'v9'] }, { select: ['#gg-addtag-type', 'annotated'] }, { key: 'Enter', target: '#gg-addtag-message' }, { key: 'Enter', target: '#gg-addtag-message', init: { ctrlKey: true } }],
  },
  'keys-other-key': { open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }), steps: [{ key: 'a' }, { key: 'Tab' }] },
  'scaffold-options': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', {
      title: 'A <title>', bodyHtml: '<p>body</p><input id="f1"><textarea id="t1"></textarea>', primaryLabel: 'Go <1>', cancelLabel: 'Back', primaryDanger: true,
      onSubmit: () => { ctx.log.push('submit'); },
      onCancel: () => ctx.log.push('cancel'),
      focusSelector: '#t1',
    }),
    steps: [{ key: 'Enter', target: '#t1' }, { key: 'Enter', target: '#f1' }, { click: CANCEL }],
  },
  'scaffold-single-button': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'Info', bodyHtml: '<p>x</p>', singleButton: true, primaryLabel: 'Close', onSubmit: () => ctx.log.push('submit'), onCancel: () => ctx.log.push('cancel') }),
    steps: [primary],
  },
  'scaffold-no-submit': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'None', bodyHtml: '<input id="f1">', onCancel: () => ctx.log.push('cancel') }),
    steps: [primary, { key: 'Enter' }, { key: 'Escape' }],
  },
  'scaffold-throws-error': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', onSubmit: () => { ctx.log.push('submit'); throw new Error('boom'); }, onIdle: () => ctx.log.push('idle') }),
    steps: [primary, primary],
  },
  'scaffold-throws-string': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', onSubmit: () => Promise.reject('plain text'), onIdle: () => ctx.log.push('idle') }),
    steps: [primary],
  },
  'scaffold-can-submit': {
    open: (d, ctx) => {
      let ok = false;
      return call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', canSubmit: () => ok, onSubmit: () => { ctx.log.push('submit'); ok = false; }, onCancel: () => { ok = true; ctx.log.push('flip'); } });
    },
    steps: [primary, { key: 'Enter' }],
  },
  'scaffold-modifier-enter': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', modifierEnterOnly: true, onSubmit: () => ctx.log.push('submit') }),
    steps: [{ key: 'Enter', target: '#f1' }, { key: 'Enter', target: '#f1', init: { metaKey: true } }],
  },
  'scaffold-busy-cancel': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', {
      title: 'T', bodyHtml: '<input id="f1"><button id="b1" type="button">b</button>', onSubmit: () => new Promise(() => undefined),
      onBusyCancel: () => ctx.log.push('busy-cancel'), onCancel: () => ctx.log.push('cancel'),
    }),
    steps: [primary, { key: 'Escape' }, { click: CANCEL }],
  },
  'scaffold-handle': {
    open: (d, ctx) => {
      const handle = call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', onSubmit: () => undefined, onCancel: () => ctx.log.push('cancel') }) as { showError(m: string): void; close(): void; cancel(): void };
      handle.showError('shown by the caller');
      ctx.log.push(['keys', Object.keys(handle).sort()]);
      return handle;
    },
    steps: [{ flush: true }],
  },
  'confirm-continue': {
    open: (d, ctx) => { const p = call(d, 'gitGraphConfirmDestructive', 'Really <do> it?') as Promise<boolean>; void p.then(v => ctx.log.push(['answer', v])); return p; },
    steps: [{ confirm: true }],
  },
  'confirm-cancel': {
    open: (d, ctx) => { const p = call(d, 'gitGraphConfirmDestructive', 'Really?') as Promise<boolean>; void p.then(v => ctx.log.push(['answer', v])); return p; },
    steps: [{ confirm: false }],
  },
  'confirm-escape': {
    open: (d, ctx) => { const p = call(d, 'gitGraphConfirmDestructive', 'Really?') as Promise<boolean>; void p.then(v => ctx.log.push(['answer', v])); return p; },
    steps: [{ key: 'Escape' }],
  },
  'run-action-direct': {
    open: (d, ctx) => call(d, 'gitGraphRunDialogAction', ctx.params(), 'someAction', { a: 1 }),
    responses: { someAction: { ok: true, extra: 1 } },
  },
  'run-action-error-no-refresh': {
    open: (d, ctx) => call(d, 'gitGraphRunDialogAction', ctx.params(), 'someAction', { a: 1 }),
    responses: { someAction: { error: 'nope' } },
  },
  'run-action-multi': {
    open: (d, ctx) => call(d, 'gitGraphRunDialogActionMulti', ctx.params(), 'pushX', [{ r: 1 }, { r: 2 }, { r: 3 }]),
    responses: { pushX: (_p, n) => (n === 2 ? { error: 'second failed' } : n === 3 ? { error: 'third failed' } : { ok: true }) },
  },
  'run-action-multi-all-fail': {
    open: (d, ctx) => call(d, 'gitGraphRunDialogActionMulti', ctx.params(), 'pushX', [{ r: 1 }]),
    responses: { pushX: { error: 'failed' } },
  },
  'run-action-multi-ok': {
    open: (d, ctx) => call(d, 'gitGraphRunDialogActionMulti', ctx.params(), 'pushX', [{ r: 1 }, { r: 2 }]),
  },
  'run-action-multi-empty': { open: (d, ctx) => call(d, 'gitGraphRunDialogActionMulti', ctx.params(), 'pushX', []) },
};

/** The pure helpers as input -> output tables. */
export function helperTable(d: Dialogs): Record<string, unknown> {
  const f = (name: string, ...args: unknown[]) => { try { return call(d, name, ...args); } catch (error) { return { threw: String((error as Error).message) }; } };
  const refNames = ['', 'ok', 'feature/x', 'a\u0001b', 'a\u007fb', 'a..b', 'a//b', 'a b', 'a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', '/a', 'a/', '-a', 'a.', 'a.lock', '@', 'a@{b', 'a@b', 'v1.0.0'];
  const remoteNames = ['', 'origin', '-x', 'a b', 'up_stream-2.x', 'a/b', 'é'];
  return {
    substituteSpaces: [['a b c', 'none'], ['a b c', 'hyphen'], ['a b c', 'underscore'], ['a b c', undefined], ['a b c', 'other'], ['', 'hyphen']].map(([t, m]) => [t, m, f('gitGraphSubstituteSpaces', t, m)]),
    validateRefName: refNames.map(n => [n, f('gitGraphValidateRefName', n)]),
    validateRemoteName: remoteNames.map(n => [n, f('gitGraphValidateRemoteName', n)]),
    defaultsFor: [['addTag', undefined], ['addTag', { type: 'annotated' }], ['merge', { noFastForward: false, extra: 1 }], ['unknown', undefined], ['unknown', { x: 1 }], ['fetchRemote', null], ['pushBranch', {}]].map(([k, o]) => [k, o, f('gitGraphDefaultsFor', k, o)]),
    defaults: d.GIT_GRAPH_DIALOG_DEFAULTS,
    checkoutKey: [f('gitGraphCheckoutAlwaysAcceptKey', { projectId: 'p', folderPath: '/r' })],
    guessIssueRegex: [undefined, [], ['x'], ['Fix #12'], ['PROJ-1 first'], ['ab-1', 'ABC-123 thing'], ['A1-2', 'x #3'], ['lower-1'], ['Z9-0']].map(s => [s, f('gitGraphGuessIssueRegex', s)]),
    summarizeTrustFields: [undefined, null, {}, { customDisplayName: 'N' }, { issueLinking: {} }, { issueLinking: { regex: 'r' } }, { issueLinking: { url: 'u' } }, { issueLinking: { regex: 'r', url: 'u' } },
      { pullRequestProvider: {} }, { pullRequestProvider: { kind: 'gitlab' } }, { pullRequestProvider: { name: 'N', kind: 'k' } },
      { customDisplayName: 'D', issueLinking: { regex: 'r', url: 'u' }, pullRequestProvider: { kind: 'github' } }].map(s => [s, f('gitGraphSummarizeTrustFields', s)]),
    diffUserDetails: [[undefined, ''], [null, ''], ['a', 'a'], ['a', ''], ['', 'b'], [undefined, 'b'], ['a', 'b'], [null, 'x']].map(([a, b]) => [a, b, f('gitGraphDiffUserDetailsField', a, b)]),
    fieldText: [f('gitGraphFieldText', 'id1', 'La<b>el', 'va"l<ue', 'pl\'ace'), f('gitGraphFieldText', 'id2', 'L'), f('gitGraphFieldText', 'id3', 'L', null, undefined)],
    fieldTextarea: [f('gitGraphFieldTextarea', 'id1', 'La<b>el', 'va<l>ue', 'pl"ace'), f('gitGraphFieldTextarea', 'id2', 'L')],
    fieldCheckbox: [f('gitGraphFieldCheckbox', 'c1', 'La<b>el', true, 'hint <h>'), f('gitGraphFieldCheckbox', 'c2', 'L', false), f('gitGraphFieldCheckbox', 'c3', 'L', undefined, '')],
    fieldSelect: [f('gitGraphFieldSelect', 's1', 'L<', [{ value: 'a"b', label: 'A<' }, { value: 'c', label: 'C' }], 'c'), f('gitGraphFieldSelect', 's2', 'L', undefined, 'x'), f('gitGraphFieldSelect', 's3', 'L', [], undefined)],
    fieldRemoteList: [f('gitGraphFieldRemoteList', 'pre', [{ name: 'o<r>' }, { name: 'b' }], ['b']), f('gitGraphFieldRemoteList', 'pre', undefined, undefined), f('gitGraphFieldRemoteList', 'pre', [{ name: 'x' }], null)],
  };
}
