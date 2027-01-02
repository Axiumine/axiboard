// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The goldens' scenarios of the branch, tag, stash, remote and user details dialogs (dialogs.scenarios.ts).
import { REMOTES, call, show, CANCEL, primary, type Scenario } from './dialogs-kit.scenarios';

export const REPOSITORY_SCENARIOS: Record<string, Scenario> = {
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
  'pushbranch-default': { open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: REMOTES }), steps: [{ select: ['#gg-pushbranch-force', 'lease'] }, primary, { confirm: true }] },
  'pushbranch-force-declined': { open: show('gitGraphShowPushBranchDialog', { name: 'feature', remotes: REMOTES }), steps: [{ select: ['#gg-pushbranch-force', 'force'] }, primary, { confirm: false }] },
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
};
