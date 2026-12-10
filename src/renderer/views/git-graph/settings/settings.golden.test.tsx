// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings (settings.ts): the Repository Settings
// drawer and the Global Preferences panel in several states, what every control
// does when changed (the window.api calls, the state of the tab, the dialogs and
// repaints it asks for), the export of the repository config, the repo-committed
// config trust prompt, Code Review bookkeeping and the pure helpers as tables.
// The legacy outputs are the goldens in testing/golden/r12b/__goldens__/settings-*.json:
// the TS module must give them again, input for input.
// Run: npx vitest run src/renderer/views/git-graph/settings
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../../ui/utils';
import * as settings from './settings';
// The HTML builders of the components (the drawer draws them as a live React root now).
import * as markup from '../../../../../testing/git-graph/settings-markup';
import { pageDeps } from '../page-deps';
import { GIT_GRAPH_SETTINGS_GLOBALS, GIT_GRAPH_SETTINGS_VALUES, installGitGraphSettings } from './island';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const golden = require('../../../../../testing/golden/index.js');

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r12b/__goldens__');

type Fn = (...args: never[]) => unknown;
type Target = Record<string, Fn>;
const htmlOf = markup as unknown as Target;

type Json = Record<string, unknown>;
let calls: unknown[][] = [];
/** A value as data: functions as '[fn]', sets and maps as lists. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value === undefined ? null : value, (_key, v) => {
  if (typeof v === 'function') return '[fn]';
  if (v instanceof Set) return { set: [...v] };
  if (v instanceof Map) return { map: [...v] };
  return v;
}));
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
const norm = (node: Node | null) => (node ? golden.normalizeHtml(node, { inner: true }) as string : null);
const normHtml = (html: string) => (html ? golden.normalizeHtml(html) as string : '');

// --- The page around the settings: the view's functions and the dialogs are stand-ins that record ---

type ApiAnswer = unknown | ((...args: unknown[]) => unknown);
let apiAnswers: Record<string, ApiAnswer> = {};
let dialogAnswers: Record<string, unknown> = {};
let consoleErrors: unknown[][] = [];
let active = true;

const DIALOGS = [
  'gitGraphShowAddRemoteDialog', 'gitGraphShowEditRemoteDialog', 'gitGraphShowDeleteRemoteDialog', 'gitGraphShowFetchRemoteDialog',
  'gitGraphShowUserDetailsDialog', 'gitGraphShowIssueLinkingDialog', 'gitGraphShowPullRequestConfigDialog', 'gitGraphShowTrustRepoConfigDialog',
];

function setPage(opts: { multi?: boolean; noPlain?: boolean; noDialogs?: boolean; noDetails?: boolean } = {}) {
  const w = window as unknown as Record<string, unknown>;
  w.escapeHtml = escapeHtml;
  w.escapeAttr = escapeAttr;
  w.pathBasename = (p: string) => String(p || '').split('/').filter(Boolean).pop() || '';
  w.gitGraphIcon = (name: string, size: number) => `<i class="ic ic-${name}" data-size="${size}"></i>`;
  w.gitGraphApi = (name: string, ...args: unknown[]) => {
    calls.push(['gitGraphApi', name, plain(args)]);
    const answer = apiAnswers[name];
    const value = typeof answer === 'function' ? (answer as (...a: unknown[]) => unknown)(...args) : answer;
    return value instanceof Promise ? value : Promise.resolve(value === undefined ? { ok: true } : value);
  };
  for (const name of ['gitGraphPaint', 'gitGraphPaintDetailsOnly', 'gitGraphLoadGraph', 'gitGraphToggleSettings']) {
    w[name] = (...args: unknown[]) => { calls.push([name, plain(args.slice(2))]); };
  }
  w.gitGraphStillActive = () => active;
  w.gitGraphIsMulti = opts.multi ? () => true : undefined;
  if (opts.noPlain) delete w.gitGraphPlainHash; else w.gitGraphPlainHash = (key: string) => String(key).replace(/^r\d+:/, '');
  w.gitGraphDetailsView = opts.noDetails ? undefined : (state: Json) => ((state.detailsSlice as Json) || state);
  w.gitGraphDetailsRepoPath = opts.noDetails ? undefined : (state: Json) => (state.detailsPath as string) || state.selectedRepo;
  for (const name of DIALOGS) {
    if (opts.noDialogs) delete w[name];
    else w[name] = (...args: unknown[]) => { calls.push([name, plain(args)]); return Promise.resolve(dialogAnswers[name]); };
  }
}

const origConsoleError = console.error;

// --- Fixtures ---

const CONFIG = {
  customDisplayName: 'Shop <app>', perRemoteVisibility: { fork: false }, issueLinking: { regex: 'PROJ-(\\d+)', url: 'https://issues.example.com/$1' },
  pullRequestProvider: { kind: 'github', name: 'GitHub' }, showRemoteBranches: true, showStashes: false, commitsOrder: 'topo', onLoadShowSpecificBranches: ['dev', 'release'],
  fetchAvatars: true, trustedExternalConfig: true, includeCommitsMentionedByReflogs: true, onlyFollowFirstParent: true, muteMergeCommits: false,
};
const PREFS = {
  dateFormat: 'iso', dateType: 'commit', graphStyle: 'angular', graphUncommittedChangesStyle: 'openAtCheckedOutCommit', graphColours: ['#111111', '#222222'],
  columnVisibility: { date: false, author: true, commit: true }, referenceLabelAlignment: 'branch-leading', combineLocalAndRemoteBranchLabels: false, markdownRendering: false,
  commitDetailsView: { location: 'docked', autoCenter: false }, fileViewType: 'list', compactFolders: false, initialLoad: 500, loadMore: 25, loadMoreAutomatically: false,
  fetchAvatars: true, repositoryDropdownOrder: 'name', dialogDefaults: { merge: { squash: true } }, contextMenuActionsVisibility: { commit: { checkout: false } },
  customBranchGlobPatterns: [{ name: 'Mine', glob: 'me/*' }], customPullRequestProviders: [{ name: 'Corp' }], customEmojiShortcodeMappings: [{ shortcode: 'x', emoji: '<' }],
};
const REMOTES = [{ name: 'origin', url: 'https://github.com/acme/shop.git' }, { name: 'fork', url: 'git@gitlab.com:me/shop.git <x>' }, { name: 'bare' }];
const REPOS = [{ path: '/work/shop' }, { path: '/work/api' }];

function makeState(over: Json = {}): Json {
  return {
    repositories: REPOS.map(r => ({ ...r })), selectedRepo: '/work/shop', repoConfig: JSON.parse(JSON.stringify(CONFIG)), remotes: JSON.parse(JSON.stringify(REMOTES)),
    globalPrefs: JSON.parse(JSON.stringify(PREFS)), headBranchName: 'main', rawCommits: Array.from({ length: 45 }, (_, i) => ({ subject: `c${i}` })),
    settingsTab: 'repository', avatarCache: new Map([['a@x', 'u']]), branchSelection: 'all', showRemoteBranches: false, order: 'date', columns: { date: true },
    ...over,
  };
}
const withDrawer = (offsets?: { top: number; height: number }) => {
  document.body.innerHTML = '<div id="body"><div class="gg-toolbar"></div><div id="gg-settings-drawer"></div></div>';
  const body = document.getElementById('body') as HTMLElement;
  if (offsets) {
    const toolbar = body.querySelector('.gg-toolbar') as HTMLElement;
    Object.defineProperty(toolbar, 'offsetTop', { value: offsets.top });
    Object.defineProperty(toolbar, 'offsetHeight', { value: offsets.height });
  }
  return body;
};

describe('Git Graph settings goldens', () => {
  let target: Target;
  const call = (m: Target, name: string, ...args: unknown[]) => (m[name] as unknown as (...a: unknown[]) => unknown)(...args);

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 0, 1, 12));
    consoleErrors = [];
    console.error = (...args: unknown[]) => { consoleErrors.push(args); };
    setPage();
    target = settings as unknown as Target;
    // The settings ask the page through page-deps.ts: the scenario's window is the page. A dialog it lacks is declined
    // (null: not there), a page without the plain hash keeps the key, without the details view the state itself, and not several repositories.
const { bindPageDeps, pageLacking } = require('../../../../../testing/page-deps.js') as {
      bindPageDeps(deps: object, source?: () => unknown): () => void;
      pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
    };
    bindPageDeps(pageDeps, pageLacking(() => window, {
      gitGraphPlainHash: (hash: string) => hash,
      gitGraphDetailsView: (state: unknown) => state,
      gitGraphDetailsRepoPath: (state: { selectedRepo?: string }) => state.selectedRepo,
      gitGraphIsMulti: () => false,
      ...Object.fromEntries(DIALOGS.map((name: string) => [name, null])),
    }));
  });
  afterAll(() => {
    vi.useRealTimers();
    console.error = origConsoleError;
    for (const name of ['escapeHtml', 'escapeAttr', 'pathBasename', 'gitGraphIcon', 'gitGraphApi', 'gitGraphPaint', 'gitGraphPaintDetailsOnly', 'gitGraphLoadGraph', 'gitGraphToggleSettings',
      'gitGraphStillActive', 'gitGraphIsMulti', 'gitGraphPlainHash', 'gitGraphDetailsView', 'gitGraphDetailsRepoPath', ...DIALOGS]) Reflect.deleteProperty(window, name);
    document.body.innerHTML = '';
  });

  test('the island publishes every global of git-graph-settings.js, and the constants', () => {
    installGitGraphSettings();
    for (const name of GIT_GRAPH_SETTINGS_GLOBALS) {
      expect(typeof (window as unknown as Record<string, unknown>)[name], name).toBe('function');
    }
    for (const name of GIT_GRAPH_SETTINGS_VALUES) expect((window as unknown as Record<string, unknown>)[name], name).toBe((settings as unknown as Record<string, unknown>)[name]);
    for (const name of [...GIT_GRAPH_SETTINGS_GLOBALS, ...GIT_GRAPH_SETTINGS_VALUES]) Reflect.deleteProperty(window, name);
  });

  const skip = !!golden.missingDeps();
  const t = (name: string, run: (m: Target) => unknown | Promise<unknown>, page: Parameters<typeof setPage>[0] = {}) => test.skipIf(skip)(name, async () => {
    calls = [];
    consoleErrors = [];
    apiAnswers = {};
    dialogAnswers = {};
    active = true;
    document.body.innerHTML = '';
    setPage(page);
    const value = plain(await run(target));
    golden.matchGolden(`settings-${name}`, value, { dir: GOLDENS });
    expect(value).toBeTruthy();
  });

  t('helpers-html', (m) => {
    const out: Json = {};
    out.field = [
      call(htmlOf, 'gitGraphSettingsField', 'id1', 'Label <b>', '<input id="id1">', 'A "hint" & more'), call(htmlOf, 'gitGraphSettingsField', 'id2', 'L', '<x>'),
    ].map(h => normHtml(h as string));
    out.select = [
      call(htmlOf, 'gitGraphSettingsSelect', 's1', [{ value: 'a', label: 'A <1>' }, { value: 'b"q', label: 'B' }], 'b"q'),
      call(htmlOf, 'gitGraphSettingsSelect', 's2', [{ value: '', label: 'None' }, { value: 'x', label: 'X' }], ''),
      call(htmlOf, 'gitGraphSettingsSelect', 's3', [{ value: 'a', label: 'A' }], 'zzz'), call(htmlOf, 'gitGraphSettingsSelect', 's4', [], 'a'),
    ].map(h => normHtml(h as string));
    out.text = [
      call(htmlOf, 'gitGraphSettingsText', 't1', 'va"lue <1>', 'ph & <2>'), call(htmlOf, 'gitGraphSettingsText', 't2', null), call(htmlOf, 'gitGraphSettingsText', 't3', 0, ''), call(htmlOf, 'gitGraphSettingsText', 't4', undefined, 'p'),
    ].map(h => normHtml(h as string));
    out.number = [
      call(htmlOf, 'gitGraphSettingsNumber', 'n1', 300, 1), call(htmlOf, 'gitGraphSettingsNumber', 'n2', undefined), call(htmlOf, 'gitGraphSettingsNumber', 'n3', NaN, 5), call(htmlOf, 'gitGraphSettingsNumber', 'n4', 0, 0), call(htmlOf, 'gitGraphSettingsNumber', 'n5', '7', 2),
    ].map(h => normHtml(h as string));
    out.checkbox = [
      call(htmlOf, 'gitGraphSettingsCheckboxRow', 'c1', 'Show <x> & y', true), call(htmlOf, 'gitGraphSettingsCheckboxRow', 'c2', 'Off', false), call(htmlOf, 'gitGraphSettingsCheckboxRow', 'c3', 'Undef'),
    ].map(h => normHtml(h as string));
    out.textarea = [
      call(htmlOf, 'gitGraphSettingsTextarea', 'a1', 'line 1\nline <2> & "3"', 'ph'), call(htmlOf, 'gitGraphSettingsTextarea', 'a2', null), call(htmlOf, 'gitGraphSettingsTextarea', 'a3', '', undefined), call(htmlOf, 'gitGraphSettingsTextarea', 'a4', '\nstarts with newline', 'p'),
    ].map(h => normHtml(h as string));
    return out;
  });

  t('helpers-data', (m) => {
    const out: Json = {};
    const repos = [{ path: '/z/beta' }, { path: '/a/alpha' }, { path: '/m/Alpha' }];
    out.sort = ['attachmentOrder', 'name', 'fullPath', undefined, 'other'].map(order => (call(m, 'gitGraphSortRepositories', repos, order) as { path: string }[]).map(r => r.path));
    out.sortEmpty = [call(m, 'gitGraphSortRepositories', null, 'name'), call(m, 'gitGraphSortRepositories', undefined, undefined)];
    const remotes = [{ remote: 'origin', name: 'main' }, { remote: 'fork', name: 'main' }, { name: 'bare' }];
    out.visible = [{}, { fork: false }, { bare: false }, { fork: 0 }, undefined, null].map(v => call(m, 'gitGraphVisibleRemotes', remotes, v));
    out.visibleNone = call(m, 'gitGraphVisibleRemotes', null, {});
    out.onLoad = [
      [{ onLoadShowSpecificBranches: ['dev', 'x'], onLoadShowCheckedOutBranch: true }, 'main'], [{ onLoadShowCheckedOutBranch: true, onLoadShowSpecificBranches: [] }, 'main'],
      [{ onLoadShowCheckedOutBranch: true }, null], [{ onLoadShowSpecificBranches: [] }, 'main'], [{}, 'main'],
    ].map(([config, head]) => { const state = { branchSelection: 'all' }; call(m, 'gitGraphApplyOnLoadSelection', state, config, head); return state; });
    out.summary = [{ someOther: 1 }, null, undefined, 'text', 5, [], { customDisplayName: 'Foo', issueLinking: { regex: 'x' }, unrelated: true }, { pullRequestProvider: null }].map(v => call(m, 'gitGraphSummarizeExternalConfig', v));
    out.reviewKey = [
      null, undefined, { mode: 'single', kind: 'commit', hash: 'abc' }, { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, { mode: 'single', kind: 'commit' },
      { mode: 'compare', fromHash: 'a', toHash: 'b' }, { mode: 'compare', fromHash: 'a' }, { mode: 'single', kind: 'commit', hash: 'r1:abc' }, { mode: 'compare', fromHash: 'r0:a', toHash: 'r1:b' }, { mode: 'other', hash: 'z' },
    ].map(data => call(m, 'gitGraphCodeReviewKeyFor', data));
    out.advanced = [PREFS, {}, { dialogDefaults: { a: 1 }, extra: 1 }].map(p => call(m, 'gitGraphAdvancedPrefsJson', p));
    out.selectedRepo = [makeState(), makeState({ selectedRepo: '/nope' }), makeState({ repositories: undefined }), { repositories: [] }].map(s => call(m, 'gitGraphSelectedRepo', s));
    out.constants = { file: m.GG_EXTERNAL_CONFIG_FILENAME, fields: m.GG_EXTERNAL_CONFIG_FIELDS, dateFormat: m.GG_DATE_FORMAT_OPTIONS, order: m.GG_ORDER_OPTIONS, fetch: m.GG_FETCH_AVATARS_OPTIONS, align: m.GG_REF_ALIGNMENT_OPTIONS };
    return out;
  });

  t('apply-config-and-prefs', (m) => {
    const out: Json = {};
    const base = () => ({ branchSelection: 'all', showRemoteBranches: true, order: 'date', firstParentOnly: false, muteMergeCommits: true, muteNonAncestors: false, columnWidths: { a: 1 } });
    const full = {
      branchDropdownSelection: ['main'], showRemoteBranches: false, commitsOrder: 'topo', onlyFollowFirstParent: true, muteMergeCommits: false, muteNonAncestors: true,
      columnWidths: { date: 90 }, showTags: false, showStashes: false, showUncommittedChanges: false, includeCommitsMentionedByReflogs: true,
    };
    const apply = (config: unknown, state: Json = base()) => { call(m, 'gitGraphApplyRepoConfigToState', state, config); return state; };
    out.state = [apply(full), apply({}), apply(null), apply(undefined), apply({ showTags: true, showStashes: true, showUncommittedChanges: true })];
    const slice = () => ({ branchSelection: 'all', repoConfig: null });
    const withSlice = (path: string, config: unknown) => {
      const state: Json = { ...base(), selectedRepo: '/work/shop', slices: new Map([['/work/shop', slice()], ['/work/api', slice()]]) };
      call(m, 'gitGraphApplyRepoConfigToState', state, config);
      return state;
    };
    out.slice = [withSlice('/work/shop', full), withSlice('/nope', full)];
    const sl = (config: unknown) => { const s = slice(); call(m, 'gitGraphApplyRepoConfigToSlice', s, config); return s; };
    out.sliceDirect = [sl(full), sl({}), sl(null)];
    const colBase = () => ({ dateFormat: 'date-time', dateType: 'author', graphStyle: 'rounded', graphColours: ['#000'], columns: { date: true, author: true }, uncommittedChangesStyle: 'x', detailsLocation: 'inline', fileViewType: 'tree', initialLoad: 300, loadMore: 100 });
    const prefsFull = { ...PREFS, dateType: 'commit' };
    const applyPrefs = (prefs: unknown) => { const state: Json = colBase(); call(m, 'gitGraphApplyGlobalPrefsToState', state, prefs); return state; };
    out.prefs = [applyPrefs(prefsFull), applyPrefs({}), applyPrefs(null), applyPrefs({ dateType: 'weird', commitDetailsView: {}, compactFolders: true, combineLocalAndRemoteBranchLabels: true, markdownRendering: true, loadMoreAutomatically: true })];
    return out;
  });

  t('load-and-patch', async (m) => {
    const out: Json = {};
    const run = async (label: string, fn: () => unknown) => { calls = []; let result: unknown; try { result = await fn(); } catch (e) { result = { threw: (e as Error).name }; } out[label] = { result: plain(result), calls }; };
    apiAnswers = { getGitGraphRepoConfig: { ok: true, config: { ...CONFIG, onLoadShowCheckedOutBranch: true, onLoadShowSpecificBranches: [] } }, getGitGraphGlobalPreferences: { ok: true, preferences: PREFS } };
    let state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadOk', async () => { await call(m, 'gitGraphLoadInitialPreferences', { id: 'p1' }, state, REPOS[0]); return state; });
    state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadNoRepo', async () => { await call(m, 'gitGraphLoadInitialPreferences', { id: 'p1' }, state, null); return state; });
    apiAnswers = { getGitGraphRepoConfig: () => Promise.reject(new Error('x')), getGitGraphGlobalPreferences: { ok: false } };
    state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadFails', async () => { await call(m, 'gitGraphLoadInitialPreferences', { id: 'p1' }, state, REPOS[0]); return state; });
    apiAnswers = { getGitGraphRepoConfig: { ok: true, config: { showTags: false } }, getGitGraphGlobalPreferences: null };
    state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadNullPrefs', async () => { await call(m, 'gitGraphLoadInitialPreferences', { id: 'p1' }, state, REPOS[0]); return state; });

    apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...(patch as Json) } }) };
    state = makeState();
    await run('patchPrimary', async () => [await call(m, 'gitGraphPatchRepoConfig', { id: 'p1' }, state, { showTags: false }), state.repoConfig]);
    state = makeState({ selectedRepo: null });
    await run('patchNoRepo', () => call(m, 'gitGraphPatchRepoConfig', { id: 'p1' }, state, { showTags: false }));
    apiAnswers = { setGitGraphRepoConfig: { ok: false, error: 'e' } };
    state = makeState();
    await run('patchFails', async () => [await call(m, 'gitGraphPatchRepoConfig', { id: 'p1' }, state, { showTags: false }), state.repoConfig]);
    apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...(patch as Json) } }) };
    const sliceState = () => makeState({ slices: new Map([['/work/api', { branchSelection: 'all' }]]) });
    state = sliceState();
    await run('patchForPrimary', async () => [await call(m, 'gitGraphPatchRepoConfigFor', { id: 'p1' }, state, '/work/shop', { showTags: false }), state.repoConfig]);
    state = sliceState();
    await run('patchForNoPath', async () => call(m, 'gitGraphPatchRepoConfigFor', { id: 'p1' }, state, undefined, { showTags: false }));
    state = sliceState();
    await run('patchForSlice', async () => [await call(m, 'gitGraphPatchRepoConfigFor', { id: 'p1' }, state, '/work/api', { showTags: false, branchDropdownSelection: ['x'] }), state.slices]);
    state = sliceState();
    await run('patchForUnknown', async () => [await call(m, 'gitGraphPatchRepoConfigFor', { id: 'p1' }, state, '/work/none', { showTags: false }), state.slices]);
    apiAnswers = { setGitGraphGlobalPreferences: (patch: unknown) => ({ ok: true, preferences: { ...PREFS, ...(patch as Json) } }) };
    state = makeState();
    await run('patchGlobal', async () => [await call(m, 'gitGraphPatchGlobalPrefs', state, { dateFormat: 'relative' }), state.dateFormat]);
    apiAnswers = { setGitGraphGlobalPreferences: { ok: false } };
    state = makeState();
    await run('patchGlobalFails', async () => [await call(m, 'gitGraphPatchGlobalPrefs', state, { dateFormat: 'relative' }), state.dateFormat]);
    state = makeState();
    await run('clearAvatars', async () => { await call(m, 'gitGraphClearAvatarCache', { id: 'p1' }, state, withDrawer()); return [state.avatarCache]; });
    state = makeState({ avatarCache: undefined });
    await run('clearAvatarsNoCache', async () => { await call(m, 'gitGraphClearAvatarCache', { id: 'p1' }, state, withDrawer()); return 'ok'; });
    return out;
  });

  t('export-config', async (m) => {
    const out: Json = {};
    const run = async (label: string, answer: unknown, state: Json, drawer = true) => {
      calls = [];
      apiAnswers = { exportGitGraphRepoConfig: answer };
      const body = drawer ? withDrawer() : (document.body.innerHTML = '', document.body);
      await call(m, 'gitGraphExportRepoConfig', { id: 'p1' }, state, body);
      out[label] = { html: norm(drawer ? document.getElementById('gg-settings-drawer') : null), calls };
    };
    await run('ok', { ok: true }, makeState());
    await run('error', { ok: false, error: 'No <permission>' }, makeState());
    await run('notAvailable', { ok: false }, makeState());
    await run('null', null, makeState());
    await run('noRepo', { ok: true }, makeState({ selectedRepo: null }));
    await run('noDrawer', { ok: true }, makeState(), false);
    return out;
  });

  t('trust-prompt', async (m) => {
    const out: Json = {};
    const run = async (label: string, over: { file?: unknown; decision?: unknown; config?: unknown; stillActive?: boolean; connected?: boolean; selected?: string; shown?: boolean; twice?: boolean; noDialogs?: boolean }) => {
      calls = [];
      consoleErrors = [];
      active = over.stillActive !== false;
      dialogAnswers = { gitGraphShowTrustRepoConfigDialog: over.decision };
      apiAnswers = { readProjectFile: over.file === undefined ? { ok: true, content: JSON.stringify({ customDisplayName: 'Team', issueLinking: { regex: 'x' }, other: 1 }) } : over.file };
      setPage({ noDialogs: over.noDialogs });
      const state = makeState({ repoConfig: over.config === undefined ? { trustedExternalConfig: false } : over.config, selectedRepo: over.selected || '/work/shop', trustPromptShownFor: over.shown ? new Set(['/work/shop']) : undefined });
      const body = withDrawer();
      if (over.connected === false) body.remove();
      await call(m, 'gitGraphMaybePromptTrust', { id: 'p1' }, state, body, REPOS[0]);
      if (over.twice) await call(m, 'gitGraphMaybePromptTrust', { id: 'p1' }, state, body, REPOS[0]);
      await flush();
      out[label] = { calls, shown: plain(state.trustPromptShownFor), errors: plain(consoleErrors) };
    };
    await run('trusted', { decision: true });
    await run('declined', { decision: false });
    await run('dismissedNull', { decision: null });
    await run('dismissedUndefined', { decision: undefined });
    await run('alreadyTrusted', { config: { trustedExternalConfig: true } });
    await run('noConfig', { config: null });
    await run('alreadyShown', { shown: true, decision: true });
    await run('twice', { twice: true, decision: true });
    await run('noFile', { file: { ok: false } });
    await run('fileNotText', { file: { ok: true, content: 5 } });
    await run('badJson', { file: { ok: true, content: '{nope' } });
    await run('noFields', { file: { ok: true, content: '{"other":1}' } });
    await run('arrayJson', { file: { ok: true, content: '[1]' } });
    await run('inactive', { stillActive: false, decision: true });
    await run('disconnected', { connected: false, decision: true });
    await run('otherRepoSelected', { selected: '/work/api', decision: true });
    await run('noDialog', { noDialogs: true });
    calls = [];
    out.noRepo = await call(m, 'gitGraphMaybePromptTrust', { id: 'p1' }, makeState(), withDrawer(), null);
    out.optional = [await call(m, 'gitGraphOptionalDialog', 'gitGraphShowTrustRepoConfigDialog', { a: 1 }, 'b'), await call(m, 'gitGraphOptionalDialog', 'doesNotExist', 1), plain(consoleErrors)];
    out.detect = await call(m, 'gitGraphDetectExternalConfigSummary', REPOS[0]);
    return out;
  });

  t('code-review', async (m) => {
    const out: Json = {};
    const run = async (label: string, state: Json, fn: () => unknown) => {
      calls = [];
      let result: unknown;
      try { result = await fn(); } catch (e) { result = { threw: (e as Error).name }; }
      await flush();
      out[label] = { result: plain(result), state: plain(state), calls };
    };
    apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...(patch as Json) } }) };
    const detailsOf = (hash: string) => ({ mode: 'single', kind: 'commit', hash });
    let state: Json = makeState({ detailsData: detailsOf('abc'), codeReview: null });
    await run('hydrateNone', state, () => call(m, 'gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('abc'), repoConfig: { codeReview: { abc: { reviewedPaths: ['a.js', 'b.js'], startedAt: 111 } } } });
    await run('hydrateRecord', state, () => call(m, 'gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, codeReview: { key: 'x' } });
    await run('hydrateUncommitted', state, () => call(m, 'gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('r1:abc'), detailsSlice: { repoConfig: { codeReview: { abc: { startedAt: 5 } } } } });
    await run('hydrateSlice', state, () => call(m, 'gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('abc'), repoConfig: undefined });
    await run('hydrateNoConfig', state, () => call(m, 'gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('abc') });
    await run('start', state, () => call(m, 'gitGraphStartCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' } });
    await run('startNoKey', state, () => call(m, 'gitGraphStartCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ detailsData: detailsOf('abc'), codeReview: { key: 'abc', reviewedPaths: new Set(['a.js']), startedAt: 9 }, repoConfig: { codeReview: { abc: {}, keep: { reviewedPaths: [] } } } });
    await run('end', state, () => call(m, 'gitGraphEndCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ codeReview: null });
    await run('endNone', state, () => call(m, 'gitGraphEndCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ codeReview: { key: 'abc', reviewedPaths: new Set(), startedAt: 9 } });
    await run('setReviewed', state, () => call(m, 'gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), 'a.js', true));
    await run('setNotReviewed', state, () => call(m, 'gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), 'a.js', false));
    await run('setNoPath', state, () => call(m, 'gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), '', true));
    state = makeState({ codeReview: null });
    await run('setNoReview', state, () => call(m, 'gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), 'a.js', true));
    state = makeState({ codeReview: { key: 'abc', reviewedPaths: new Set(['done.js']), startedAt: 1 } });
    await run('markActive', state, () => call(m, 'gitGraphMarkFileReviewedIfActive', { id: 'p1' }, state, withDrawer(), 'a.js'));
    await run('markAlready', state, () => call(m, 'gitGraphMarkFileReviewedIfActive', { id: 'p1' }, state, withDrawer(), 'done.js'));
    await run('markNoPath', state, () => call(m, 'gitGraphMarkFileReviewedIfActive', { id: 'p1' }, state, withDrawer(), ''));
    state = makeState({ detailsData: detailsOf('abc'), detailsPath: '/work/api', slices: new Map([['/work/api', { branchSelection: 'all' }]]) });
    await run('persistOther', state, () => call(m, 'gitGraphPersistCodeReview', { id: 'p1' }, state, 'abc', { reviewedPaths: ['z'], startedAt: 2 }));
    state = makeState({ detailsData: detailsOf('abc') });
    await run('persistDelete', state, () => call(m, 'gitGraphPersistCodeReview', { id: 'p1' }, state, 'abc', null));
    state = makeState({ detailsData: detailsOf('abc') });
    await run('persistNoDetailsFns', state, () => call(m, 'gitGraphPersistCodeReview', { id: 'p1' }, state, 'abc', { reviewedPaths: [] }));
    const controls = (data: unknown, review: unknown) => normHtml(call(htmlOf, 'gitGraphCodeReviewControlsHtml', { detailsData: data, codeReview: review }) as string);
    out.controls = [controls({ mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, null), controls(detailsOf('abc'), null), controls(detailsOf('abc'), { key: 'abc' }), controls(detailsOf('abc'), { key: 'other' }), controls(null, null)];
    // The button: Start when no review runs, End when one does.
    const host = document.createElement('div');
    host.innerHTML = '<button id="gg-code-review-toggle">x</button>';
    document.body.appendChild(host);
    state = makeState({ detailsData: detailsOf('abc'), codeReview: null });
    call(m, 'gitGraphWireCodeReviewControls', { id: 'p1' }, state, withDrawer(), host);
    await run('wireStart', state, () => (host.querySelector('#gg-code-review-toggle') as HTMLElement).click());
    await run('wireEnd', state, () => (host.querySelector('#gg-code-review-toggle') as HTMLElement).click());
    out.wireNone = call(m, 'gitGraphWireCodeReviewControls', { id: 'p1' }, state, withDrawer(), document.createElement('div'));
    return out;
  });
  t('code-review-no-plain', (m) => [
    call(m, 'gitGraphCodeReviewKeyFor', { mode: 'single', kind: 'commit', hash: 'r1:abc' }), call(m, 'gitGraphCodeReviewKeyFor', { mode: 'compare', fromHash: 'r0:a', toHash: 'r1:b' }),
    call(m, 'gitGraphCodeReviewView', { a: 1 }), (() => { const s = { repoConfig: { codeReview: { abc: { startedAt: 1 } } }, detailsData: { mode: 'single', kind: 'commit', hash: 'abc' } }; call(m, 'gitGraphHydrateCodeReviewForDetails', s); return s; })(),
  ], { noPlain: true, noDetails: true });

  /** The drawer opened on `state`, then each interaction: the drawer, the calls and the state after it. */
  const drive = async (m: Target, state: Json, steps: [string, 'click' | 'check' | 'uncheck' | 'value' | 'change', unknown?][], opts: { top?: number; height?: number; project?: Json } = {}) => {
    const body = withDrawer(opts.top === undefined ? undefined : { top: opts.top, height: opts.height ?? 40 });
    const project = opts.project || { id: 'p1' };
    const drawer = body.querySelector('#gg-settings-drawer') as HTMLElement;
    calls = [];
    call(m, 'gitGraphRenderSettingsDrawer', project, state, body);
    // Per step the drawer is compared without the live state of its controls (the toggles are in the calls and the state).
    const structure = () => golden.normalizeHtml(drawer, { inner: true, formState: false }) as string;
    let previous = structure();
    const log: Json[] = [{ step: 'opened', html: norm(drawer), style: { display: drawer.style.display, top: drawer.style.top, maxHeight: drawer.style.maxHeight }, calls }];
    calls = [];
    for (const [selector, action, arg] of steps) {
      const el = drawer.querySelector(selector) as HTMLInputElement | null;
      if (!el) { log.push({ step: `${selector} missing` }); continue; }
      if (action === 'click') el.click();
      else {
        if (action === 'check') el.checked = true;
        else if (action === 'uncheck') el.checked = false;
        else if (action === 'value') el.value = String(arg);
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      await flush();
      const html = structure();
      // The drawer's HTML is kept when a step changed it (a tab, a reload after a dialog); unchanged, only that is said.
      log.push({ step: `${action} ${selector}${arg !== undefined ? ` ${String(arg)}` : ''}`, ...(html === previous ? { htmlSame: true } : { html }), calls, state: plain({ ...state, rawCommits: undefined }) });
      previous = html;
      calls = [];
    }
    return log;
  };

  t('drawer-repository', (m) => drive(m, makeState(), [], { top: 41, height: 46 }));
  t('drawer-repository-defaults', (m) => drive(m, makeState({ repoConfig: undefined, remotes: undefined, globalPrefs: undefined }), []));
  t('drawer-repository-empty-config', (m) => drive(m, makeState({ repoConfig: {}, remotes: [] }), []));
  t('drawer-repository-multi', (m) => drive(m, makeState({ selectedRepo: '/work/api' }), []), { multi: true });
  t('drawer-global', (m) => drive(m, makeState({ settingsTab: 'global' }), []));
  t('drawer-global-defaults', (m) => drive(m, makeState({ settingsTab: 'global', globalPrefs: undefined }), []));
  t('drawer-global-empty-prefs', (m) => drive(m, makeState({ settingsTab: 'global', globalPrefs: { commitDetailsView: {}, columnVisibility: {} } }), []));
  t('drawer-no-repository', (m) => drive(m, makeState({ selectedRepo: null }), []));
  t('drawer-no-toolbar', async (m) => {
    document.body.innerHTML = '<div id="body"><div id="gg-settings-drawer"></div></div>';
    const body = document.getElementById('body') as HTMLElement;
    call(m, 'gitGraphRenderSettingsDrawer', { id: 'p1' }, makeState(), body);
    return { html: norm(body), style: (body.querySelector('#gg-settings-drawer') as HTMLElement).getAttribute('style') };
  });
  t('drawer-no-drawer', (m) => {
    document.body.innerHTML = '<div id="body"></div>';
    return { result: call(m, 'gitGraphRenderSettingsDrawer', { id: 'p1' }, makeState(), document.getElementById('body')) ?? null };
  });

  t('drawer-tabs-and-close', (m) => drive(m, makeState(), [['[data-tab="global"]', 'click'], ['[data-tab="repository"]', 'click'], ['#gg-settings-close', 'click']]));

  t('drawer-repository-controls', (m) => {
    apiAnswers = {
      setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...(patch as Json) } }),
      getGitGraphUserDetails: { ok: true, details: { name: 'Demo', email: 'd@x' } },
      exportGitGraphRepoConfig: { ok: true }, clearGitGraphAvatarCache: { ok: true },
    };
    dialogAnswers = {
      gitGraphShowIssueLinkingDialog: { regex: 'ISS-(\\d+)', url: 'https://i/$1', useGlobally: true },
      gitGraphShowPullRequestConfigDialog: { kind: 'gitlab' },
    };
    return drive(m, makeState(), [
      ['#gg-setting-display-name', 'value', '  New name  '], ['#gg-setting-display-name', 'value', '   '],
      ['#gg-remote-add', 'click'], ['.gg-remote-edit[data-remote="origin"]', 'click'], ['.gg-remote-delete[data-remote="fork"]', 'click'], ['.gg-remote-fetch[data-remote="bare"]', 'click'],
      ['.gg-remote-visible[data-remote="fork"]', 'check'], ['.gg-remote-visible[data-remote="origin"]', 'uncheck'],
      ['#gg-user-details-btn', 'click'], ['#gg-issue-linking-btn', 'click'], ['#gg-pr-config-btn', 'click'],
      ['#gg-export-config-btn', 'click'], ['#gg-clear-avatar-cache-btn', 'click'],
    ]);
  });

  t('drawer-repository-toggles', (m) => {
    apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...(patch as Json) } }) };
    const ids = ['show-remote-heads', 'show-tag-only', 'show-untracked', 'mailmap', 'sign-commits', 'sign-tags', 'signature-status', 'onload-scroll', 'onload-checked-out', 'fetch-prune', 'fetch-prune-tags'];
    const reload = ['show-remote', 'show-stashes', 'show-tags', 'first-parent', 'reflogs', 'show-uncommitted'];
    return drive(m, makeState(), [
      ...ids.flatMap(id => [[`#gg-setting-${id}`, 'check'], [`#gg-setting-${id}`, 'uncheck']] as [string, 'check' | 'uncheck'][]),
      ...reload.flatMap(id => [[`#gg-setting-${id}`, 'uncheck'], [`#gg-setting-${id}`, 'check']] as [string, 'check' | 'uncheck'][]),
      ['#gg-setting-mute-merge', 'check'], ['#gg-setting-mute-merge', 'uncheck'], ['#gg-setting-mute-non-ancestor', 'check'], ['#gg-setting-mute-non-ancestor', 'uncheck'],
      ['#gg-setting-order', 'value', 'author-date'], ['#gg-setting-order', 'value', 'topo'],
      ['#gg-setting-onload-specific', 'value', ' dev, ,release ,, '], ['#gg-setting-onload-specific', 'value', ''],
      ['#gg-setting-fetch-avatars', 'value', 'on'], ['#gg-setting-fetch-avatars', 'value', 'off'], ['#gg-setting-fetch-avatars', 'value', ''],
    ]);
  });

  t('drawer-global-controls', (m) => {
    apiAnswers = {
      setGitGraphGlobalPreferences: (patch: unknown) => ({ ok: true, preferences: { ...PREFS, ...(patch as Json) } }),
      clearGitGraphAvatarCache: { ok: true },
    };
    return drive(m, makeState({ settingsTab: 'global' }), [
      ['#gg-pref-date-format', 'value', 'relative'], ['#gg-pref-date-type', 'value', 'author'], ['#gg-pref-graph-style', 'value', 'rounded'],
      ['#gg-pref-uncommitted-style', 'value', 'openAtUncommitted'],
      ['#gg-pref-colours', 'value', '#aaa\n\n  #bbb  \n'], ['#gg-pref-colours', 'value', '\n \n'],
      ['#gg-pref-col-date', 'check'], ['#gg-pref-col-author', 'uncheck'], ['#gg-pref-col-commit', 'uncheck'],
      ['#gg-pref-ref-alignment', 'value', 'graph-aligned'], ['#gg-pref-combine-labels', 'check'], ['#gg-pref-markdown', 'check'],
      ['#gg-pref-details-location', 'value', 'inline'], ['#gg-pref-auto-center', 'check'], ['#gg-pref-file-view', 'value', 'tree'], ['#gg-pref-compact-folders', 'check'],
      ['#gg-pref-initial-load', 'value', '750'], ['#gg-pref-initial-load', 'value', '0'], ['#gg-pref-initial-load', 'value', 'abc'], ['#gg-pref-initial-load', 'value', '-5'],
      ['#gg-pref-load-more', 'value', '40'], ['#gg-pref-load-more', 'value', ''],
      ['#gg-pref-load-more-auto', 'check'], ['#gg-pref-fetch-avatars', 'uncheck'], ['#gg-pref-dropdown-order', 'value', 'fullPath'],
      ['#gg-clear-avatar-cache-btn-global', 'click'],
    ]);
  });

  t('drawer-global-advanced', (m) => {
    apiAnswers = { setGitGraphGlobalPreferences: (patch: unknown) => ({ ok: true, preferences: { ...PREFS, ...(patch as Json) } }) };
    return drive(m, makeState({ settingsTab: 'global' }), [
      ['#gg-pref-advanced', 'value', '{ not json'], ['#gg-pref-advanced-save', 'click'], ['#gg-pref-advanced-save', 'click'],
      ['#gg-pref-advanced', 'value', '{"dialogDefaults":{"merge":{"squash":false}}}'], ['#gg-pref-advanced-save', 'click'],
      ['#gg-pref-advanced', 'value', '[1,'], ['#gg-pref-advanced-save', 'click'],
    ]);
  });

  t('drawer-global-no-avatar-cache', (m) => {
    apiAnswers = { clearGitGraphAvatarCache: { ok: true } };
    return drive(m, makeState({ settingsTab: 'global', avatarCache: undefined }), [['#gg-clear-avatar-cache-btn-global', 'click']]);
  });

  t('drawer-no-dialogs', (m) => drive(m, makeState(), [['#gg-remote-add', 'click'], ['#gg-issue-linking-btn', 'click'], ['.gg-remote-edit[data-remote="origin"]', 'click']]), { noDialogs: true });
  t('drawer-dialog-dismissed', (m) => {
    apiAnswers = { getGitGraphUserDetails: { ok: false } };
    return drive(m, makeState(), [['#gg-issue-linking-btn', 'click'], ['#gg-pr-config-btn', 'click'], ['#gg-user-details-btn', 'click']]);
  });
});
