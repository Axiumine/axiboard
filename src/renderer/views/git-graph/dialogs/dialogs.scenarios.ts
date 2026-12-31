// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the Git Graph dialogs goldens (testing/golden/r12b/__goldens__/dialogs-*.json):
// each opens one dialog, drives it (typing, checking, clicking, keys, the
// confirmation) against a window.api that records its calls, and records the
// dialog's normalized HTML after every step, the focus, the calls, the
// refresh callbacks and how the dialog's promise ended. The same scenarios ran
// against the legacy file to make the goldens.
/// <reference types="node" />
import { golden, invoke } from '../../../../../testing/git-graph/kit';
import { fieldsIn, saidBy } from '../../../../common/unknown-values';
import { REMOTES, call, show, CANCEL, primary, type Scenario, type Dialogs } from './dialogs-kit.scenarios';
import { REPOSITORY_SCENARIOS } from './dialogs-repository.scenarios';

export { golden };

/** An action whose second and third calls fail, each with its own error. */
function secondAndThirdFail(_params: unknown, n: number): unknown {
  if (n === 2) return { error: 'second failed' };
  return n === 3 ? { error: 'third failed' } : { ok: true };
}
export { GOLDENS } from './dialogs-kit.scenarios';
export type { Ctx, Dialogs, Scenario, Step } from './dialogs-kit.scenarios';

/** The Enter that ends a composition of an input method: a keydown with keyCode 229, which a dialog must ignore. */
const COMPOSING_ENTER = { keyCode: 229 };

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
      void Promise.resolve(first).then(() => {
        const second = call(d, 'gitGraphShowCheckoutCommitDialog', ctx.params({ commitHash: 'def456' }));
        ctx.log.push(['second returned', second instanceof Promise]);
        void Promise.resolve(second).then((result) => ctx.log.push(['second result', result]));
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

  ...REPOSITORY_SCENARIOS,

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
    steps: [{ type: ['#gg-createbranch-name', 'k'] }, { key: 'Enter', init: { isComposing: true } }, { key: 'Enter', init: COMPOSING_ENTER }, { key: 'Enter' }],
  },
  'keys-enter-textarea': {
    open: show('gitGraphShowAddTagDialog', { commitHash: 'abc123' }),
    steps: [{ type: ['#gg-addtag-name', 'v9'] }, { select: ['#gg-addtag-type', 'annotated'] }, { key: 'Enter', target: '#gg-addtag-message' }, { key: 'Enter', target: '#gg-addtag-message', init: { ctrlKey: true } }],
  },
  'keys-other-key': { open: show('gitGraphShowCreateBranchDialog', { commitHash: 'abc123' }), steps: [{ key: 'a' }, { key: 'Tab' }] },
  'scaffold-options': {
    open: (d, ctx) =>
      call(d, 'gitGraphOpenDialog', {
        title: 'A <title>',
        bodyHtml: '<p>body</p><input id="f1"><textarea id="t1"></textarea>',
        primaryLabel: 'Go <1>',
        cancelLabel: 'Back',
        primaryDanger: true,
        onSubmit: () => {
          ctx.log.push('submit');
        },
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
    open: (d, ctx) =>
      call(d, 'gitGraphOpenDialog', {
        title: 'T',
        bodyHtml: '<input id="f1">',
        onSubmit: () => {
          ctx.log.push('submit');
          throw new Error('boom');
        },
        onIdle: () => ctx.log.push('idle'),
      }),
    steps: [primary, primary],
  },
  'scaffold-throws-string': {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the case under test: a submit rejected with a plain string, which the dialog shows as it is
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', onSubmit: () => Promise.reject('plain text'), onIdle: () => ctx.log.push('idle') }),
    steps: [primary],
  },
  'scaffold-can-submit': {
    open: (d, ctx) => {
      let ok = false;
      return call(d, 'gitGraphOpenDialog', {
        title: 'T',
        bodyHtml: '<input id="f1">',
        canSubmit: () => ok,
        onSubmit: () => {
          ctx.log.push('submit');
          ok = false;
        },
        onCancel: () => {
          ok = true;
          ctx.log.push('flip');
        },
      });
    },
    steps: [primary, { key: 'Enter' }],
  },
  'scaffold-modifier-enter': {
    open: (d, ctx) => call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', modifierEnterOnly: true, onSubmit: () => ctx.log.push('submit') }),
    steps: [
      { key: 'Enter', target: '#f1' },
      { key: 'Enter', target: '#f1', init: { metaKey: true } },
    ],
  },
  'scaffold-busy-cancel': {
    open: (d, ctx) =>
      call(d, 'gitGraphOpenDialog', {
        title: 'T',
        bodyHtml: '<input id="f1"><button id="b1" type="button">b</button>',
        onSubmit: () => new Promise(() => undefined),
        onBusyCancel: () => ctx.log.push('busy-cancel'),
        onCancel: () => ctx.log.push('cancel'),
      }),
    steps: [primary, { key: 'Escape' }, { click: CANCEL }],
  },
  'scaffold-handle': {
    open: (d, ctx) => {
      const handle = fieldsIn(call(d, 'gitGraphOpenDialog', { title: 'T', bodyHtml: '<input id="f1">', onSubmit: () => undefined, onCancel: () => ctx.log.push('cancel') }));
      invoke(handle, 'showError', 'shown by the caller');
      ctx.log.push(['keys', Object.keys(handle).sort((a, b) => a.localeCompare(b))]);
      return handle;
    },
    steps: [{ flush: true }],
  },
  'confirm-continue': {
    open: (d, ctx) => {
      const p = Promise.resolve(call(d, 'gitGraphConfirmDestructive', 'Really <do> it?'));
      void p.then((v) => ctx.log.push(['answer', v]));
      return p;
    },
    steps: [{ confirm: true }],
  },
  'confirm-cancel': {
    open: (d, ctx) => {
      const p = Promise.resolve(call(d, 'gitGraphConfirmDestructive', 'Really?'));
      void p.then((v) => ctx.log.push(['answer', v]));
      return p;
    },
    steps: [{ confirm: false }],
  },
  'confirm-escape': {
    open: (d, ctx) => {
      const p = Promise.resolve(call(d, 'gitGraphConfirmDestructive', 'Really?'));
      void p.then((v) => ctx.log.push(['answer', v]));
      return p;
    },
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
    responses: { pushX: secondAndThirdFail },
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

/** What the helpers that draw a field give. */
function fieldTables(f: (name: string, ...args: unknown[]) => unknown) {
  return {
    fieldText: [f('gitGraphFieldText', 'id1', 'La<b>el', 'va"l<ue', "pl'ace"), f('gitGraphFieldText', 'id2', 'L'), f('gitGraphFieldText', 'id3', 'L', null, undefined)],
    fieldTextarea: [f('gitGraphFieldTextarea', 'id1', 'La<b>el', 'va<l>ue', 'pl"ace'), f('gitGraphFieldTextarea', 'id2', 'L')],
    fieldCheckbox: [f('gitGraphFieldCheckbox', 'c1', 'La<b>el', true, 'hint <h>'), f('gitGraphFieldCheckbox', 'c2', 'L', false), f('gitGraphFieldCheckbox', 'c3', 'L', undefined, '')],
    fieldSelect: [
      f(
        'gitGraphFieldSelect',
        's1',
        'L<',
        [
          { value: 'a"b', label: 'A<' },
          { value: 'c', label: 'C' },
        ],
        'c',
      ),
      f('gitGraphFieldSelect', 's2', 'L', undefined, 'x'),
      f('gitGraphFieldSelect', 's3', 'L', [], undefined),
    ],
    fieldRemoteList: [f('gitGraphFieldRemoteList', 'pre', [{ name: 'o<r>' }, { name: 'b' }], ['b']), f('gitGraphFieldRemoteList', 'pre', undefined, undefined), f('gitGraphFieldRemoteList', 'pre', [{ name: 'x' }], null)],
  };
}

/** Names to validate, good and bad. */
const refNames = ['', 'ok', 'feature/x', 'a\u0001b', 'a\u007fb', 'a..b', 'a//b', 'a b', 'a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', '/a', 'a/', '-a', 'a.', 'a.lock', '@', 'a@{b', 'a@b', 'v1.0.0'];
const remoteNames = ['', 'origin', '-x', 'a b', 'up_stream-2.x', 'a/b', 'é'];

/** Repository configs to sum up for the trust dialog. */
const trustConfigs = [
  undefined,
  null,
  {},
  { customDisplayName: 'N' },
  { issueLinking: {} },
  { issueLinking: { regex: 'r' } },
  { issueLinking: { url: 'u' } },
  { issueLinking: { regex: 'r', url: 'u' } },
  { pullRequestProvider: {} },
  { pullRequestProvider: { kind: 'gitlab' } },
  { pullRequestProvider: { name: 'N', kind: 'k' } },
  { customDisplayName: 'D', issueLinking: { regex: 'r', url: 'u' }, pullRequestProvider: { kind: 'github' } },
];

/** The pure helpers as input -> output tables. */
export function helperTable(d: Dialogs): Record<string, unknown> {
  const f = (name: string, ...args: unknown[]) => {
    try {
      return call(d, name, ...args);
    } catch (error) {
      return { threw: saidBy(error) };
    }
  };
  return {
    substituteSpaces: [
      ['a b c', 'none'],
      ['a b c', 'hyphen'],
      ['a b c', 'underscore'],
      ['a b c', undefined],
      ['a b c', 'other'],
      ['', 'hyphen'],
    ].map(([t, m]) => [t, m, f('gitGraphSubstituteSpaces', t, m)]),
    validateRefName: refNames.map((n) => [n, f('gitGraphValidateRefName', n)]),
    validateRemoteName: remoteNames.map((n) => [n, f('gitGraphValidateRemoteName', n)]),
    defaultsFor: [
      ['addTag', undefined],
      ['addTag', { type: 'annotated' }],
      ['merge', { noFastForward: false, extra: 1 }],
      ['unknown', undefined],
      ['unknown', { x: 1 }],
      ['fetchRemote', null],
      ['pushBranch', {}],
    ].map(([k, o]) => [k, o, f('gitGraphDefaultsFor', k, o)]),
    defaults: d.GIT_GRAPH_DIALOG_DEFAULTS,
    checkoutKey: [f('gitGraphCheckoutAlwaysAcceptKey', { projectId: 'p', folderPath: '/r' })],
    guessIssueRegex: [undefined, [], ['x'], ['Fix #12'], ['PROJ-1 first'], ['ab-1', 'ABC-123 thing'], ['A1-2', 'x #3'], ['lower-1'], ['Z9-0']].map((s) => [s, f('gitGraphGuessIssueRegex', s)]),
    summarizeTrustFields: trustConfigs.map((s) => [s, f('gitGraphSummarizeTrustFields', s)]),
    diffUserDetails: [
      [undefined, ''],
      [null, ''],
      ['a', 'a'],
      ['a', ''],
      ['', 'b'],
      [undefined, 'b'],
      ['a', 'b'],
      [null, 'x'],
    ].map(([a, b]) => [a, b, f('gitGraphDiffUserDetailsField', a, b)]),
    ...fieldTables(f),
  };
}
