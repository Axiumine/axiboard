// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph context menus (menus.ts): every builder (commit,
// Uncommitted Changes, local and remote branch, tag, stash, file, column header,
// link) with its items in each state (head commit, current branch tip, selected
// branches, remotes, pull request provider, issue linking, menu visibility
// preferences), and what clicking each item does (the dialogs opened with which
// parameters, the window.api calls, the callbacks of the view). The legacy
// outputs are the goldens in testing/golden/r12b/__goldens__/menus-*.json: the
// TS module must give them again, input for input.
// Run: npx vitest run src/renderer/views/git-graph/menus
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as menus from './menus';
import { pageDeps } from '../page-deps';
import { GIT_GRAPH_MENUS_GLOBALS, installGitGraphMenus } from './island';
import type { GgMenuItem } from './menus';
import { answerWith, golden, invoke, isPromise, isSet } from '../../../../../testing/git-graph/kit';
import { narrowed } from '../../../../common/narrow';
import { fieldsIn, isList, isObject } from '../../../../common/unknown-values';

const require = createRequire(import.meta.url);

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r12b/__goldens__');

/** What a builder gives: the items of a menu, every field of which an item may lack. */
const isItems = (value: unknown): value is GgMenuItem[] => isList(value) && value.every(isObject);
/** A builder of menus.ts, by name. */
const call = (name: string, ...args: unknown[]): unknown => invoke(menus, name, ...args);
const itemsOf = (name: string, ...args: unknown[]): GgMenuItem[] => narrowed(call(name, ...args), isItems, name);
/** The dispatch's: null for a target with no menu. */
const itemsOrNone = (name: string, ...args: unknown[]): GgMenuItem[] | null => (call(name, ...args) === null ? null : itemsOf(name, ...args));

// --- The page around the menus: dialogs and the shared menu are stand-ins that record ---

const DIALOGS = [
  'AddTag', 'ApplyStash', 'CheckoutCommit', 'CheckoutRemoteBranch', 'CherryPick', 'CleanUntracked', 'CreateBranch', 'DeleteBranch',
  'DeleteRemoteBranch', 'DeleteTag', 'DropCommit', 'DropStash', 'FetchIntoLocalBranch', 'Merge', 'PopStash', 'PullBranch', 'PushBranch',
  'PushTag', 'Rebase', 'RenameBranch', 'ResetFileToRevision', 'ResetToCommit', 'ResetUncommitted', 'Revert', 'StashCreateBranch',
  'StashPush', 'TagDetails',
].map(name => `gitGraphShow${name}Dialog`);
const ICON_NAMES = ['tag', 'branch', 'cherryPick', 'revert', 'merge', 'rebase', 'reset', 'stash', 'push', 'archive', 'check'];

let calls: unknown[][] = [];

/** A value as data: functions as '[fn]', sets as lists. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value === undefined ? null : value, (_key, v: unknown) => {
  if (typeof v === 'function') return '[fn]';
  if (isSet(v)) return { set: [...v] };
  return v;
}));

function setPage(opts: { icons?: boolean; kn?: boolean; menu?: boolean } = {}) {
  for (const name of DIALOGS) Reflect.set(window, name, (params: unknown) => { calls.push([name, plain(params)]); return `${name} done`; });
  Reflect.set(window, 'PICONS', opts.icons === false ? {} : Object.fromEntries(ICON_NAMES.map(n => [n, (size?: number) => `<svg data-icon="${n}" data-size="${size}"></svg>`])));
  if (opts.menu === false) Reflect.deleteProperty(window, 'showContextMenu');
  else Reflect.set(window, 'showContextMenu', (items: GgMenuItem[], position: unknown) => { calls.push(['showContextMenu', items.map(i => i.label || i.head || (i.sep ? '---' : '?')), plain(position)]); });
  if (opts.kn) Reflect.set(window, 'knGitMenuItems', (ctx: { projectId?: string }, kind: string, commit?: { hash?: string }) => { calls.push(['knGitMenuItems', kind, commit?.hash ?? null]); return [{ id: 'kn', label: `Knowledge ${kind}`, onClick: () => calls.push(['kn click', ctx.projectId]) }]; });
  else Reflect.deleteProperty(window, 'knGitMenuItems');
}

type ApiAnswer = unknown | ((...args: unknown[]) => unknown);
function setApi(answers: Record<string, ApiAnswer> | null) {
  if (answers === null) { Reflect.set(window, 'api', undefined); return {}; }
  const api: Record<string, unknown> = {};
  for (const [name, answer] of Object.entries(answers)) {
    api[name] = (...args: unknown[]) => {
      calls.push([name, plain(args)]);
      const value = answerWith(answer, args);
      return isPromise(value) ? value : Promise.resolve(value);
    };
  }
  Reflect.set(window, 'api', api);
  return api;
}
const writeApi = (extra: Record<string, ApiAnswer> = {}) => {
  const api: Record<string, ApiAnswer> = { runGitGraphAction: { ok: true }, saveGitGraphArchive: { ok: true, path: '/tmp/x.zip' }, ...extra };
  Object.assign(setApi(api), {
    writeClipboard: (text: unknown) => { calls.push(['writeClipboard', text]); },
    openExternal: (url: unknown) => { calls.push(['openExternal', url]); },
  });
};

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** The ctx the view builds, with the callbacks recording what they are given. */
function ctxOf(over: Record<string, unknown> = {}) {
  const note = (name: string) => (...args: unknown[]) => { calls.push([name, plain(args)]); };
  return {
    projectId: 'p1', folderPath: '/work/shop', refresh: note('refresh'), onActionError: note('onActionError'),
    head: { hash: 'h0', branch: 'main' },
    remotes: [{ name: 'origin', url: 'https://github.com/acme/shop.git' }, { name: 'fork', url: 'git@gitlab.com:me/shop.git' }],
    defaultRemoteName: 'origin', defaultBranch: 'main', dialogDefaults: { merge: { squash: true }, addTag: { push: true }, createBranch: { checkout: true } },
    selectedBranchKeys: 'all',
    onSelectBranch: note('onSelectBranch'), onUnselectBranch: note('onUnselectBranch'),
    onColumnVisibilityChange: note('onColumnVisibilityChange'), onCommitsOrderChange: note('onCommitsOrderChange'),
    onOpenSourceControlView: note('onOpenSourceControlView'),
    onSelectForCompare: note('onSelectForCompare'), onCompare: note('onCompare'), isChecked: (hash: string) => hash === 'ticked',
    onViewDiff: note('onViewDiff'), onViewFileAtRevision: note('onViewFileAtRevision'), onViewDiffWithWorkingFile: note('onViewDiffWithWorkingFile'),
    onOpenFile: note('onOpenFile'), onMarkFileReviewed: note('onMarkFileReviewed'),
    ...over,
  };
}

/** The items as data, then each click: the calls it makes (the async ones awaited). */
async function describeItems(items: GgMenuItem[] | null): Promise<unknown> {
  if (!items) return null;
  const out: unknown[] = [];
  for (const item of items) {
    const { onClick, ...fields } = item;
    const entry: Record<string, unknown> = { fields: plain(fields) };
    if (onClick) {
      calls = [];
      try {
        const result = await onClick();
        await flush();
        entry.click = calls;
        entry.result = plain(result);
      } catch (error) {
        entry.click = calls;
        entry.threw = fieldsIn(error).name;
      }
    }
    out.push(entry);
  }
  calls = [];
  return out;
}

// --- Fixtures ---

const COMMIT = { hash: 'abc1234def', shortHash: 'abc1234', subject: 'Fix <totals> & tax', parents: ['p0'], children: [{ hash: 'k1', parents: ['abc1234def'] }] };
const MERGE_COMMIT = { ...COMMIT, hash: 'mer9999', shortHash: 'mer9999', parents: ['p0', 'p1'] };
const ROOT_COMMIT = { ...COMMIT, hash: 'r00t', shortHash: 'r00t', parents: [] };
const FORKED = { ...COMMIT, hash: 'fork111', shortHash: 'fork111', children: [{ hash: 'k1', parents: ['fork111'] }, { hash: 'k2', parents: ['fork111'] }] };
const MERGE_CHILD = { ...COMMIT, hash: 'mc1', shortHash: 'mc1', children: [{ hash: 'k1', parents: ['mc1', 'z'] }] };
const GITHUB = { kind: 'github', name: 'GitHub' };
const ISSUE = { regex: '(PROJ)-(\\d+)', url: 'https://issues.example.com/$1/$2/$3' };
const FILE = { path: 'src/cart.ts', relativePath: 'src/cart.ts', absolutePath: '/work/shop/src/cart.ts', status: 'modified', existsOnDisk: true, isWorkingTreeSide: false, isHistoricalSingleCommit: true, revisionHash: 'abc1234def', revisionShortHash: 'abc1234' };

describe('Git Graph menus goldens', () => {
  beforeAll(() => {
    setPage();
    writeApi();
    // The menus ask the page through page-deps.ts: the scenario's window is the page, and a page without a context menu
    // or the knowledge links does nothing and adds no items.
const { bindPageDeps, pageLacking } = require('../../../../../testing/page-deps.js') as {
      bindPageDeps(deps: object, source?: () => unknown): () => void;
      pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
    };
    bindPageDeps(pageDeps, pageLacking(() => window, { showContextMenu: () => undefined, knGitMenuItems: () => [] }));
  });
  afterAll(() => {
    for (const name of [...DIALOGS, 'PICONS', 'showContextMenu', 'knGitMenuItems', 'api']) Reflect.deleteProperty(window, name);
    document.body.innerHTML = '';
  });

  test('the island publishes every global of git-graph-menus.js', () => {
    installGitGraphMenus();
    for (const name of GIT_GRAPH_MENUS_GLOBALS) {
      expect(typeof Reflect.get(window, name), name).toBe('function');
      Reflect.deleteProperty(window, name);
    }
  });

  const skip = !!golden.missingDeps();
  const t = (name: string, run: () => unknown, page: { icons?: boolean; kn?: boolean; menu?: boolean } = {}) => test.skipIf(skip)(name, async () => {
    calls = [];
    document.body.innerHTML = '';
    setPage(page);
    writeApi();
    const value = plain(await run());
    golden.matchGolden(`menus-${name}`, value, { dir: GOLDENS });
    expect(value).toBeTruthy();
  });

  /** Builds with each ctx and describes it. */
  const menusOf = async (builder: string, cases: Record<string, Record<string, unknown>>) => {
    const out: Record<string, unknown> = {};
    for (const [label, over] of Object.entries(cases)) out[label] = await describeItems(itemsOf(builder, ctxOf(over)));
    return out;
  };

  t('helpers', async () => {
    const out: Record<string, unknown> = {};
    out.isBranchSelected = [
      ['all', 'x'], [null, 'x'], [undefined, 'x'], [new Set(['a']), 'a'], [new Set(['a']), 'b'], [['a', 'b'], 'b'], [['a'], 'z'], [{}, 'a'], ['none', 'a'],
    ].map(([sel, key]) => call('gitGraphIsBranchSelected', sel, key));
    out.isHead = [
      { head: { hash: 'a', branch: 'main' }, commit: { hash: 'a' } }, { head: { hash: 'a' }, commit: { hash: 'a' } }, { head: { hash: null }, commit: { hash: null } },
      { head: { hash: 'a' }, commit: { hash: 'b' } }, {}, { head: { hash: 'a' } },
    ].map(ctx => [call('gitGraphIsHeadCommit', ctx), call('gitGraphIsCurrentBranchTip', ctx)]);
    out.dropVisible = [
      null, {}, { parents: [] }, { parents: ['a', 'b'] }, { parents: ['a'], children: [] }, { parents: ['a'], children: [{}, {}] },
      { parents: ['a'], children: [{ parents: ['a', 'b'] }] }, { parents: ['a'], children: [{ parents: ['a'] }] }, { parents: ['a'], children: [{}] },
    ].map(c => call('gitGraphCommitDropVisible', c));
    out.nextTag = [['v2.0', 'v10.1', 'v9'], ['release', 'nightly'], [], null, ['1', '2.5-rc', '2'], ['x7y', 'v3'], [null, '']].map(n => call('gitGraphSuggestNextTagName', n));
    out.issueUrl = [
      [ISSUE, 'feature/PROJ-42-cart'], [ISSUE, 'nothing'], [ISSUE, ''], [null, 'PROJ-1'], [{ regex: '(', url: 'u' }, 'x'], [{ regex: 'a', url: '' }, 'a'],
      [{ regex: '(\\d+)', url: 'https://x/$1/$2' }, 'n5'], [{ regex: '(\\d+)-(\\d+)', url: '$2-$1-$9' }, '1-2'],
    ].map(([linking, text]) => call('gitGraphBuildIssueUrl', linking, text));
    out.parseRemote = [
      'https://github.com/acme/shop.git', 'https://user@github.com/acme/shop', 'ssh://git@host.example:2222/group/sub/repo.git/', 'git@gitlab.com:me/shop.git',
      'git@bitbucket.org:team/repo', 'file:///tmp/repo', 'nonsense', '', null, 'https://host/solo',
    ].map(url => call('gitGraphParseRemoteUrl', url));
    const info = { sourceRemoteUrl: 'https://github.com/acme/shop.git', sourceRemoteName: 'origin', sourceBranch: 'feat/x y', destRemoteUrl: 'https://github.com/up/shop.git', destRemoteName: 'upstream', destBranch: 'main' };
    out.prUrl = [
      null, { kind: 'github' }, { kind: 'gitlab' }, { kind: 'bitbucket' }, { kind: 'custom', templateUrl: 'https://x/$1/$2/$3/$4/$5/$6/$7/$8/$9' }, { kind: 'custom' }, { kind: 'other' },
    ].map(provider => [call('gitGraphBuildPullRequestUrl', provider, info), call('gitGraphBuildPullRequestUrl', provider, { sourceBranch: 'b', destBranch: 'd' })]);
    const rctx = (provider: unknown, extra: Record<string, unknown> = {}) => ({ pullRequestProvider: provider, remotes: ctxOf().remotes, defaultBranch: 'dev', ...extra });
    out.resolvePr = [
      call('gitGraphResolvePullRequestUrl', rctx(GITHUB), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx(GITHUB), 'feat', 'fork'),
      call('gitGraphResolvePullRequestUrl', rctx({ ...GITHUB, sourceRemote: 'fork', destRemote: 'origin', destBranch: 'release' }), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx({ ...GITHUB, sourceRemote: 'ghost' }), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx({ ...GITHUB, destRemote: 'ghost' }), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx({ kind: 'gitlab' }, { defaultBranch: undefined }), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx(null), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx(GITHUB, { remotes: [] }), 'feat'),
      call('gitGraphResolvePullRequestUrl', rctx(GITHUB, { remotes: undefined }), 'feat'),
    ];
    const items: GgMenuItem[] = [{ id: 'a', label: 'A' }, { sep: true }, { id: 'b', label: 'B' }, { sep: true }, { id: 'c', label: 'C' }, { sep: true }];
    const apply = (visibility: unknown) => itemsOf('gitGraphApplyMenuVisibility', items, { contextMenuActionsVisibility: visibility }, 'commit').map(i => i.id || '---');
    out.visibility = [
      apply(undefined), apply({}), apply({ commit: { b: false } }), apply({ commit: { a: false, c: false } }), apply({ commit: { a: false, b: false, c: false } }),
      apply({ commit: { a: true, b: 0 } }), apply({ other: { a: false } }), apply({ commit: { b: false } }),
    ];
    out.visibilityLeading = itemsOf('gitGraphApplyMenuVisibility', [{ sep: true }, { id: 'x', label: 'X' }, { sep: true }, { sep: true }, { id: 'y', label: 'Y' }], {}, 'commit').map(i => i.id || '---');
    out.icons = [['tag'], ['check', 12], ['nope'], ['merge', 0]].map(([name, size]) => call('gitGraphMenuIcon', name, size));
    return out;
  });

  t('helpers-no-icons', () => ({ icons: [['tag'], ['check', 12]].map(([name, size]) => call('gitGraphMenuIcon', name, size)) }), { icons: false });

  t('copy-open-immediate-archive', async () => {
    const out: Record<string, unknown> = {};
    const run = async (label: string, fn: () => unknown) => { calls = []; try { out[label] = { result: plain(await fn()), calls }; } catch (e) { out[label] = { threw: fieldsIn(e).name, calls }; } };
    await run('copy', () => { call('gitGraphCopyText', 'hello'); call('gitGraphCopyText', null); call('gitGraphCopyText', 42); });
    await run('open', () => call('gitGraphOpenExternal', 'https://example.com'));
    setApi(null);
    await run('copyNoApi', () => call('gitGraphCopyText', 'x'));
    await run('openNoApi', () => call('gitGraphOpenExternal', 'x'));
    await run('immediateNoApi', () => call('gitGraphRunImmediateAction', ctxOf(), 'a', {}));
    await run('archiveNoApi', () => call('gitGraphRunCreateArchive', ctxOf(), { ref: 'a' }));
    for (const [label, answer] of Object.entries({ ok: { ok: true, n: 1 }, cancelled: { cancelled: true }, error: { error: 'boom: <x>' }, empty: null })) {
      writeApi({ runGitGraphAction: answer, saveGitGraphArchive: answer });
      await run(`immediate-${label}`, () => call('gitGraphRunImmediateAction', ctxOf(), 'checkoutBranchImmediate', { name: 'dev' }));
      await run(`immediate-${label}-bare-ctx`, () => call('gitGraphRunImmediateAction', { projectId: 'p', folderPath: '/f' }, 'x', undefined));
      await run(`archive-${label}`, () => call('gitGraphRunCreateArchive', ctxOf(), { ref: 'v1', refType: 'tag', remote: 'origin', suggestedName: 'v1' }));
      await run(`archive-${label}-bare-ctx`, () => call('gitGraphRunCreateArchive', { projectId: 'p', folderPath: '/f' }, { ref: 'v1' }));
    }
    writeApi({ writeClipboard: undefined });
    Reflect.deleteProperty(fieldsIn(Reflect.get(window, 'api')), 'writeClipboard');
    await run('copyNoClipboard', () => call('gitGraphCopyText', 'x'));
    return out;
  });

  t('commit', () => menusOf('gitGraphBuildCommitMenu', {
    plain: { commit: COMMIT },
    head: { commit: COMMIT, head: { hash: COMMIT.hash, branch: 'main' } },
    headDetached: { commit: COMMIT, head: { hash: COMMIT.hash, branch: null } },
    ticked: { commit: { ...COMMIT, hash: 'ticked' } },
    compareBase: { commit: COMMIT, compareBase: { hash: 'zzz', label: 'zzz1111' } },
    compareBaseSelf: { commit: COMMIT, compareBase: { hash: COMMIT.hash, label: 'self' } },
    merge: { commit: MERGE_COMMIT },
    root: { commit: ROOT_COMMIT },
    forked: { commit: FORKED },
    mergeChild: { commit: MERGE_CHILD },
    tags: { commit: COMMIT, tags: ['v1.2', 'v10.0-rc', 'nightly'] },
    noDefaults: { commit: COMMIT, dialogDefaults: undefined },
    noHead: { commit: COMMIT, head: undefined },
    noCommit: { commit: undefined },
    hidden: { commit: COMMIT, contextMenuActionsVisibility: { commit: { addTag: false, checkout: false, copySubject: false } } },
    hiddenSeps: { commit: COMMIT, contextMenuActionsVisibility: { commit: { cherrypick: false, revert: false, resetCurrentBranchToCommit: false, merge: false, rebase: false } } },
    noCallbacks: { commit: COMMIT, onSelectForCompare: undefined, onCompare: undefined, compareBase: { hash: 'z', label: 'zz' }, isChecked: undefined, refresh: undefined },
  }), { kn: true });

  t('commit-no-knowledge-no-icons', () => menusOf('gitGraphBuildCommitMenu', { plain: { commit: COMMIT } }), { icons: false });

  t('uncommitted', () => menusOf('gitGraphBuildUncommittedMenu', {
    plain: {},
    untracked: { hasUntrackedFiles: true },
    compareBase: { compareBase: { hash: 'abc', label: 'abc1234' }, hasUntrackedFiles: true },
    ticked: { isChecked: (hash: string) => hash === '#uncommitted' },
    hidden: { hasUntrackedFiles: true, contextMenuActionsVisibility: { uncommittedChanges: { stash: false, clean: false, reset: false } } },
    hiddenAll: { contextMenuActionsVisibility: { uncommittedChanges: { selectForCompare: false, stash: false, reset: false, openSourceControlView: false } } },
    noCallbacks: { onOpenSourceControlView: undefined, dialogDefaults: undefined },
  }), { kn: true });

  t('local-branch', () => menusOf('gitGraphBuildLocalBranchMenu', {
    current: { localBranch: { name: 'main', hash: 'h0' } },
    other: { localBranch: { name: 'feature/PROJ-42', hash: 'h1' } },
    selectedSet: { localBranch: { name: 'dev' }, selectedBranchKeys: new Set(['dev']) },
    unselectedList: { localBranch: { name: 'dev' }, selectedBranchKeys: ['other'] },
    nothingSelected: { localBranch: { name: 'dev' }, selectedBranchKeys: null },
    issue: { localBranch: { name: 'feature/PROJ-42' }, issueLinking: ISSUE },
    prGithub: { localBranch: { name: 'feat/x' }, pullRequestProvider: GITHUB },
    prGitlab: { localBranch: { name: 'feat/x' }, pullRequestProvider: { kind: 'gitlab', sourceRemote: 'fork' } },
    prBitbucket: { localBranch: { name: 'feat/x' }, pullRequestProvider: { kind: 'bitbucket', destBranch: 'develop' } },
    prCustom: { localBranch: { name: 'feat/x' }, pullRequestProvider: { kind: 'custom', templateUrl: 'https://pr.example.com/$3?b=$4&to=$8' }, issueLinking: ISSUE },
    prNoRemotes: { localBranch: { name: 'feat/x' }, pullRequestProvider: GITHUB, remotes: [] },
    remoteMatches: { localBranch: { name: 'dev' }, remoteBranchesByLocalName: { dev: [{ remote: 'origin' }, { remote: 'fork' }] } },
    noBranch: { localBranch: undefined },
    hidden: { localBranch: { name: 'dev' }, contextMenuActionsVisibility: { branch: { rename: false, push: false, copyName: false } } },
    noCallbacks: { localBranch: { name: 'dev' }, selectedBranchKeys: 'none', onSelectBranch: undefined, onUnselectBranch: undefined, dialogDefaults: undefined },
    unselectNoCallback: { localBranch: { name: 'dev' }, onUnselectBranch: undefined },
  }));

  t('remote-branch', () => menusOf('gitGraphBuildRemoteBranchMenu', {
    plain: { remoteBranch: { remote: 'origin', name: 'dev', hash: 'h2' }, localBranches: [] },
    localMatch: { remoteBranch: { remote: 'origin', name: 'dev' }, localBranches: [{ name: 'dev', hash: 'h2' }] },
    localMatchCurrent: { remoteBranch: { remote: 'origin', name: 'main' }, localBranches: [{ name: 'main' }] },
    noLocalList: { remoteBranch: { remote: 'origin', name: 'dev' }, localBranches: undefined },
    selected: { remoteBranch: { remote: 'origin', name: 'dev' }, selectedBranchKeys: new Set(['origin/dev']) },
    unselected: { remoteBranch: { remote: 'origin', name: 'dev' }, selectedBranchKeys: ['fork/dev'] },
    issue: { remoteBranch: { remote: 'fork', name: 'PROJ-9' }, issueLinking: ISSUE },
    pr: { remoteBranch: { remote: 'fork', name: 'feat' }, pullRequestProvider: GITHUB },
    prNoRemote: { remoteBranch: { remote: 'origin', name: 'feat' }, pullRequestProvider: GITHUB, remotes: undefined },
    noBranch: { remoteBranch: undefined },
    hidden: { remoteBranch: { remote: 'origin', name: 'dev' }, localBranches: [{ name: 'dev' }], contextMenuActionsVisibility: { remoteBranch: { delete: false, pull: false, fetchIntoLocalBranch: false } } },
  }));

  t('tag', async () => {
    const out = await menusOf('gitGraphBuildTagMenu', {
      lightweight: { tag: { name: 'v1.0', hash: 'h3', annotated: false } },
      noTag: { tag: undefined },
      hidden: { tag: { name: 'v1.0' }, contextMenuActionsVisibility: { tag: { delete: false, createArchive: false } } },
    });
    writeApi({ getGitGraphTagDetails: { ok: true, tag: { tagger: 'Demo <d@x>', message: 'Release <1>', objectHash: 'ob1' } } });
    out.annotatedFull = await describeItems(itemsOf('gitGraphBuildTagMenu', ctxOf({ tag: { name: 'v2.0', hash: 'h4', annotated: true } })));
    writeApi({ getGitGraphTagDetails: { ok: false, error: 'x' } });
    out.annotatedNotOk = await describeItems(itemsOf('gitGraphBuildTagMenu', ctxOf({ tag: { name: 'v2.0', hash: 'h4', annotated: true } })));
    writeApi({ getGitGraphTagDetails: () => Promise.reject(new Error('down')) });
    out.annotatedRejects = await describeItems(itemsOf('gitGraphBuildTagMenu', ctxOf({ tag: { name: 'v2.0', hash: 'h4', annotated: true } })));
    writeApi({ getGitGraphTagDetails: { ok: true } });
    out.annotatedNoTag = await describeItems(itemsOf('gitGraphBuildTagMenu', ctxOf({ tag: { name: 'v2.0', hash: 'h4', annotated: true } })));
    setApi({});
    out.annotatedNoApiFn = await describeItems(itemsOf('gitGraphBuildTagMenu', ctxOf({ tag: { name: 'v2.0', hash: 'h4', annotated: true } })));
    setApi(null);
    out.annotatedNoApi = await describeItems(itemsOf('gitGraphBuildTagMenu', ctxOf({ tag: { name: 'v2.0', hash: 'h4', annotated: true } })));
    return out;
  });

  t('stash', () => menusOf('gitGraphBuildStashMenu', {
    byIndex: { stash: { hash: 'sh1', index: 2, branch: 'main', message: 'WIP on <main>' } },
    byRef: { stash: { hash: 'sh1', index: 0, ref: 'stash@{7}', message: 'x' } },
    noStash: { stash: undefined },
    hidden: { stash: { hash: 's', index: 0, message: 'm' }, contextMenuActionsVisibility: { stash: { apply: false, pop: false, copyHash: false } } },
  }));

  t('file', () => menusOf('gitGraphBuildFileMenu', {
    historical: { file: FILE },
    workingTree: { file: { ...FILE, isWorkingTreeSide: true, isHistoricalSingleCommit: false } },
    gone: { file: { ...FILE, existsOnDisk: false } },
    noRelative: { file: { path: 'a/b.js', absolutePath: '/x/a/b.js' } },
    reviewActive: { file: FILE, codeReview: { key: 'abc', reviewedPaths: new Set() } },
    reviewDone: { file: FILE, codeReview: { key: 'abc', reviewedPaths: new Set(['src/cart.ts']) } },
    reviewNoPaths: { file: FILE, codeReview: { key: 'abc' } },
    noFile: { file: undefined },
    hidden: { file: FILE, contextMenuActionsVisibility: { commitDetailsViewFile: { viewDiff: false, copyAbsolutePath: false, resetFileToRevision: false } } },
    noCallbacks: { file: FILE, onViewDiff: undefined, onViewFileAtRevision: undefined, onViewDiffWithWorkingFile: undefined, onOpenFile: undefined, onMarkFileReviewed: undefined, codeReview: { reviewedPaths: new Set() } },
  }));

  t('column-header', () => menusOf('gitGraphBuildColumnHeaderMenu', {
    all: { columnHeader: { columnVisibility: { date: true, author: true, commit: true }, commitsOrder: 'date' } },
    some: { columnHeader: { columnVisibility: { date: false, author: true }, commitsOrder: 'topo' } },
    authorDate: { columnHeader: { columnVisibility: {}, commitsOrder: 'author-date' } },
    empty: { columnHeader: undefined },
    noCallbacks: { columnHeader: {}, onColumnVisibilityChange: undefined, onCommitsOrderChange: undefined },
  }));

  t('column-header-no-icons', () => menusOf('gitGraphBuildColumnHeaderMenu', { all: { columnHeader: { columnVisibility: { date: true }, commitsOrder: 'date' } } }), { icons: false });

  t('link', () => menusOf('gitGraphBuildLinkMenu', { link: { link: { url: 'https://example.com/a?b=1' } }, none: { link: undefined } }));

  t('dispatch', async () => {
    const out: Record<string, unknown> = {};
    const el = (attrs: Record<string, string>, nested = false) => {
      const outer = document.createElement('div');
      const inner = document.createElement('span');
      for (const [k, v] of Object.entries(attrs)) (nested ? outer : inner).setAttribute(k, v);
      outer.appendChild(inner);
      document.body.appendChild(outer);
      return inner;
    };
    const ctx = ctxOf({
      commit: COMMIT, localBranch: { name: 'dev' }, remoteBranch: { remote: 'origin', name: 'dev' }, tag: { name: 'v1' }, stash: { index: 0, hash: 'h', message: 'm' },
      file: FILE, columnHeader: { columnVisibility: {}, commitsOrder: 'date' }, link: { url: 'https://e.com' }, codeReview: null,
    });
    const labelsOf = (items: GgMenuItem[] | null) => (items ? items.map(i => i.label || (i.sep ? '---' : i.id)) : null);
    const kinds: Record<string, Record<string, string>> = {
      commit: { 'data-gg-kind': 'commit' }, uncommitted: { 'data-gg-kind': 'uncommitted' },
      branchLocal: { 'data-gg-kind': 'branch', 'data-gg-ref-type': 'local' }, branchNoType: { 'data-gg-kind': 'branch' },
      branchRemote: { 'data-gg-kind': 'branch', 'data-gg-ref-type': 'remote' }, remoteBranch: { 'data-gg-kind': 'remote-branch' },
      tag: { 'data-gg-kind': 'tag' }, stash: { 'data-gg-kind': 'stash' }, file: { 'data-gg-kind': 'file' },
      columnHeader: { 'data-gg-kind': 'column-header' }, link: { 'data-gg-kind': 'link' }, unknown: { 'data-gg-kind': 'weird' }, none: {},
    };
    const dispatched: Record<string, unknown> = {};
    out.dispatch = dispatched;
    for (const [label, attrs] of Object.entries(kinds)) dispatched[label] = labelsOf(itemsOrNone('gitGraphBuildMenuItems', el(attrs), ctx));
    out.nested = labelsOf(itemsOf('gitGraphBuildMenuItems', el({ 'data-gg-kind': 'tag' }, true), ctx));
    out.attrs = call('gitGraphReadTargetAttrs', el({ 'data-gg-kind': 'file', 'data-gg-hash': 'h1', 'data-gg-ref-name': 'main', 'data-gg-remote': 'origin', 'data-gg-ref-type': 'remote', 'data-gg-file-path': 'a/b.js' }, true));
    out.attrsNone = call('gitGraphReadTargetAttrs', document.createElement('i'));
    out.attrsNull = call('gitGraphReadTargetAttrs', null);
    out.closest = [call('gitGraphClosestAttr', el({ 'data-x': '1' }, true), 'data-x'), call('gitGraphClosestAttr', el({}), 'data-x'), call('gitGraphClosestAttr', undefined, 'data-x'), call('gitGraphClosestAttr', el({ 'data-x': '' }), 'data-x')];
    calls = [];
    const shown = itemsOf('gitGraphShowContextMenu', el({ 'data-gg-kind': 'link' }), ctx, { x: 3, y: 4 });
    out.show = { labels: labelsOf(shown), calls: plain(calls) };
    calls = [];
    out.showUnknown = { items: call('gitGraphShowContextMenu', el({ 'data-gg-kind': 'nope' }), ctx, { x: 1, y: 2 }), calls: plain(calls) };
    setPage({ menu: false });
    out.showNoMenu = { labels: labelsOf(itemsOf('gitGraphShowContextMenu', el({ 'data-gg-kind': 'link' }), ctx, { x: 3, y: 4 })), calls: plain(calls) };
    return out;
  });
});
