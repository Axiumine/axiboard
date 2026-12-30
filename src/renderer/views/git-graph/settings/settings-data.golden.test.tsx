// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings (settings.ts) without the drawer on screen: the markup of its controls and the pure helpers
// as tables, a config and the preferences applied and patched, the export, the repo-committed config trust prompt and
// Code Review bookkeeping. The legacy outputs are the goldens in testing/golden/r12b/__goldens__/settings-*.json.
// Run: npx vitest run src/renderer/views/git-graph/settings
process.env.TZ = 'UTC';

import { describe } from 'vitest';
import * as settings from './settings';
// The HTML builders of the components (the drawer draws them as a live React root now).
import * as markup from '../../../../../testing/git-graph/settings-markup';
import { first } from '../../../../../testing/must';
import { invoke } from '../../../../../testing/git-graph/kit';
import { plain, flush, norm, normHtml, CONFIG, PREFS, REPOS, makeState, withDrawer } from './settings.scenarios';
import { installSettingsPage, settingsCase as t, call, rec, setPage } from './settings-page.scenarios';
import { narrowed } from '../../../../common/narrow';
import { fieldsIn, isList } from '../../../../common/unknown-values';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';
import { wireShell } from '../../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

type Json = Record<string, unknown>;

describe('Git Graph settings goldens: data', () => {
  installSettingsPage();

  t('helpers-html', () => {
    const out: Json = {};
    out.field = [invoke(markup, 'gitGraphSettingsField', 'id1', 'Label <b>', '<input id="id1">', 'A "hint" & more'), invoke(markup, 'gitGraphSettingsField', 'id2', 'L', '<x>')].map((h) => normHtml(String(h)));
    out.select = [
      invoke(
        markup,
        'gitGraphSettingsSelect',
        's1',
        [
          { value: 'a', label: 'A <1>' },
          { value: 'b"q', label: 'B' },
        ],
        'b"q',
      ),
      invoke(
        markup,
        'gitGraphSettingsSelect',
        's2',
        [
          { value: '', label: 'None' },
          { value: 'x', label: 'X' },
        ],
        '',
      ),
      invoke(markup, 'gitGraphSettingsSelect', 's3', [{ value: 'a', label: 'A' }], 'zzz'),
      invoke(markup, 'gitGraphSettingsSelect', 's4', [], 'a'),
    ].map((h) => normHtml(String(h)));
    out.text = [invoke(markup, 'gitGraphSettingsText', 't1', 'va"lue <1>', 'ph & <2>'), invoke(markup, 'gitGraphSettingsText', 't2', null), invoke(markup, 'gitGraphSettingsText', 't3', 0, ''), invoke(markup, 'gitGraphSettingsText', 't4', undefined, 'p')].map((h) => normHtml(String(h)));
    out.number = [invoke(markup, 'gitGraphSettingsNumber', 'n1', 300, 1), invoke(markup, 'gitGraphSettingsNumber', 'n2', undefined), invoke(markup, 'gitGraphSettingsNumber', 'n3', NaN, 5), invoke(markup, 'gitGraphSettingsNumber', 'n4', 0, 0), invoke(markup, 'gitGraphSettingsNumber', 'n5', '7', 2)].map((h) =>
      normHtml(String(h)),
    );
    out.checkbox = [invoke(markup, 'gitGraphSettingsCheckboxRow', 'c1', 'Show <x> & y', true), invoke(markup, 'gitGraphSettingsCheckboxRow', 'c2', 'Off', false), invoke(markup, 'gitGraphSettingsCheckboxRow', 'c3', 'Undef')].map((h) => normHtml(String(h)));
    out.textarea = [invoke(markup, 'gitGraphSettingsTextarea', 'a1', 'line 1\nline <2> & "3"', 'ph'), invoke(markup, 'gitGraphSettingsTextarea', 'a2', null), invoke(markup, 'gitGraphSettingsTextarea', 'a3', '', undefined), invoke(markup, 'gitGraphSettingsTextarea', 'a4', '\nstarts with newline', 'p')].map((h) =>
      normHtml(String(h)),
    );
    return out;
  });

  t('helpers-data', () => {
    const out: Json = {};
    const repos = [{ path: '/z/beta' }, { path: '/a/alpha' }, { path: '/m/Alpha' }];
    out.sort = ['attachmentOrder', 'name', 'fullPath', undefined, 'other'].map((order) => narrowed(call('gitGraphSortRepositories', repos, order), isList, 'the sorted repositories').map((r) => fieldsIn(r).path));
    out.sortEmpty = [call('gitGraphSortRepositories', null, 'name'), call('gitGraphSortRepositories', undefined, undefined)];
    const remotes = [{ remote: 'origin', name: 'main' }, { remote: 'fork', name: 'main' }, { name: 'bare' }];
    out.visible = [{}, { fork: false }, { bare: false }, { fork: 0 }, undefined, null].map((v) => call('gitGraphVisibleRemotes', remotes, v));
    out.visibleNone = call('gitGraphVisibleRemotes', null, {});
    out.onLoad = [
      [{ onLoadShowSpecificBranches: ['dev', 'x'], onLoadShowCheckedOutBranch: true }, 'main'],
      [{ onLoadShowCheckedOutBranch: true, onLoadShowSpecificBranches: [] }, 'main'],
      [{ onLoadShowCheckedOutBranch: true }, null],
      [{ onLoadShowSpecificBranches: [] }, 'main'],
      [{}, 'main'],
    ].map(([config, head]) => {
      const state = { branchSelection: 'all' };
      call('gitGraphApplyOnLoadSelection', state, config, head);
      return state;
    });
    out.summary = [{ someOther: 1 }, null, undefined, 'text', 5, [], { customDisplayName: 'Foo', issueLinking: { regex: 'x' }, unrelated: true }, { pullRequestProvider: null }].map((v) => call('gitGraphSummarizeExternalConfig', v));
    out.reviewKey = [
      null,
      undefined,
      { mode: 'single', kind: 'commit', hash: 'abc' },
      { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' },
      { mode: 'single', kind: 'commit' },
      { mode: 'compare', fromHash: 'a', toHash: 'b' },
      { mode: 'compare', fromHash: 'a' },
      { mode: 'single', kind: 'commit', hash: 'r1:abc' },
      { mode: 'compare', fromHash: 'r0:a', toHash: 'r1:b' },
      { mode: 'other', hash: 'z' },
    ].map((data) => call('gitGraphCodeReviewKeyFor', data));
    out.advanced = [PREFS, {}, { dialogDefaults: { a: 1 }, extra: 1 }].map((p) => call('gitGraphAdvancedPrefsJson', p));
    out.selectedRepo = [makeState(), makeState({ selectedRepo: '/nope' }), makeState({ repositories: undefined }), { repositories: [] }].map((s) => call('gitGraphSelectedRepo', s));
    out.constants = { file: settings.GG_EXTERNAL_CONFIG_FILENAME, fields: settings.GG_EXTERNAL_CONFIG_FIELDS, dateFormat: settings.GG_DATE_FORMAT_OPTIONS, order: settings.GG_ORDER_OPTIONS, fetch: settings.GG_FETCH_AVATARS_OPTIONS, align: settings.GG_REF_ALIGNMENT_OPTIONS };
    return out;
  });

  t('apply-config-and-prefs', () => {
    const out: Json = {};
    const base = () => ({ branchSelection: 'all', showRemoteBranches: true, order: 'date', firstParentOnly: false, muteMergeCommits: true, muteNonAncestors: false, columnWidths: { a: 1 } });
    const full = {
      branchDropdownSelection: ['main'],
      showRemoteBranches: false,
      commitsOrder: 'topo',
      onlyFollowFirstParent: true,
      muteMergeCommits: false,
      muteNonAncestors: true,
      columnWidths: { date: 90 },
      showTags: false,
      showStashes: false,
      showUncommittedChanges: false,
      includeCommitsMentionedByReflogs: true,
    };
    const apply = (config: unknown, state: Json = base()) => {
      call('gitGraphApplyRepoConfigToState', state, config);
      return state;
    };
    out.state = [apply(full), apply({}), apply(null), apply(undefined), apply({ showTags: true, showStashes: true, showUncommittedChanges: true })];
    const slice = () => ({ branchSelection: 'all', repoConfig: null });
    const withSlice = (path: string, config: unknown) => {
      const state: Json = {
        ...base(),
        selectedRepo: '/work/shop',
        slices: new Map([
          ['/work/shop', slice()],
          ['/work/api', slice()],
        ]),
      };
      call('gitGraphApplyRepoConfigToState', state, config);
      return state;
    };
    out.slice = [withSlice('/work/shop', full), withSlice('/nope', full)];
    const sl = (config: unknown) => {
      const s = slice();
      call('gitGraphApplyRepoConfigToSlice', s, config);
      return s;
    };
    out.sliceDirect = [sl(full), sl({}), sl(null)];
    const colBase = () => ({ dateFormat: 'date-time', dateType: 'author', graphStyle: 'rounded', graphColours: ['#000'], columns: { date: true, author: true }, uncommittedChangesStyle: 'x', detailsLocation: 'inline', fileViewType: 'tree', initialLoad: 300, loadMore: 100 });
    const prefsFull = { ...PREFS, dateType: 'commit' };
    const applyPrefs = (prefs: unknown) => {
      const state: Json = colBase();
      call('gitGraphApplyGlobalPrefsToState', state, prefs);
      return state;
    };
    out.prefs = [applyPrefs(prefsFull), applyPrefs({}), applyPrefs(null), applyPrefs({ dateType: 'weird', commitDetailsView: {}, compactFolders: true, combineLocalAndRemoteBranchLabels: true, markdownRendering: true, loadMoreAutomatically: true })];
    return out;
  });

  t('load-and-patch', async () => {
    const out: Json = {};
    const run = async (label: string, fn: () => unknown) => {
      rec.calls = [];
      let result: unknown;
      try {
        result = await fn();
      } catch (e) {
        result = { threw: fieldsIn(e).name };
      }
      out[label] = { result: plain(result), calls: rec.calls };
    };
    rec.apiAnswers = { getGitGraphRepoConfig: { ok: true, config: { ...CONFIG, onLoadShowCheckedOutBranch: true, onLoadShowSpecificBranches: [] } }, getGitGraphGlobalPreferences: { ok: true, preferences: PREFS } };
    let state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadOk', async () => {
      await call('gitGraphLoadInitialPreferences', { id: 'p1' }, state, REPOS[0]);
      return state;
    });
    state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadNoRepo', async () => {
      await call('gitGraphLoadInitialPreferences', { id: 'p1' }, state, null);
      return state;
    });
    rec.apiAnswers = { getGitGraphRepoConfig: () => Promise.reject(new Error('x')), getGitGraphGlobalPreferences: { ok: false } };
    state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadFails', async () => {
      await call('gitGraphLoadInitialPreferences', { id: 'p1' }, state, REPOS[0]);
      return state;
    });
    rec.apiAnswers = { getGitGraphRepoConfig: { ok: true, config: { showTags: false } }, getGitGraphGlobalPreferences: null };
    state = makeState({ repoConfig: undefined, globalPrefs: undefined });
    await run('loadNullPrefs', async () => {
      await call('gitGraphLoadInitialPreferences', { id: 'p1' }, state, REPOS[0]);
      return state;
    });

    rec.apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...fieldsIn(patch) } }) };
    state = makeState();
    await run('patchPrimary', async () => [await call('gitGraphPatchRepoConfig', { id: 'p1' }, state, { showTags: false }), state.repoConfig]);
    state = makeState({ selectedRepo: null });
    await run('patchNoRepo', () => call('gitGraphPatchRepoConfig', { id: 'p1' }, state, { showTags: false }));
    rec.apiAnswers = { setGitGraphRepoConfig: { ok: false, error: 'e' } };
    state = makeState();
    await run('patchFails', async () => [await call('gitGraphPatchRepoConfig', { id: 'p1' }, state, { showTags: false }), state.repoConfig]);
    rec.apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...fieldsIn(patch) } }) };
    const sliceState = () => makeState({ slices: new Map([['/work/api', { branchSelection: 'all' }]]) });
    state = sliceState();
    await run('patchForPrimary', async () => [await call('gitGraphPatchRepoConfigFor', { id: 'p1' }, state, '/work/shop', { showTags: false }), state.repoConfig]);
    state = sliceState();
    await run('patchForNoPath', () => call('gitGraphPatchRepoConfigFor', { id: 'p1' }, state, undefined, { showTags: false }));
    state = sliceState();
    await run('patchForSlice', async () => [await call('gitGraphPatchRepoConfigFor', { id: 'p1' }, state, '/work/api', { showTags: false, branchDropdownSelection: ['x'] }), state.slices]);
    state = sliceState();
    await run('patchForUnknown', async () => [await call('gitGraphPatchRepoConfigFor', { id: 'p1' }, state, '/work/none', { showTags: false }), state.slices]);
    rec.apiAnswers = { setGitGraphGlobalPreferences: (patch: unknown) => ({ ok: true, preferences: { ...PREFS, ...fieldsIn(patch) } }) };
    state = makeState();
    await run('patchGlobal', async () => [await call('gitGraphPatchGlobalPrefs', state, { dateFormat: 'relative' }), state.dateFormat]);
    rec.apiAnswers = { setGitGraphGlobalPreferences: { ok: false } };
    state = makeState();
    await run('patchGlobalFails', async () => [await call('gitGraphPatchGlobalPrefs', state, { dateFormat: 'relative' }), state.dateFormat]);
    state = makeState();
    await run('clearAvatars', async () => {
      await call('gitGraphClearAvatarCache', { id: 'p1' }, state, withDrawer());
      return [state.avatarCache];
    });
    state = makeState({ avatarCache: undefined });
    await run('clearAvatarsNoCache', async () => {
      await call('gitGraphClearAvatarCache', { id: 'p1' }, state, withDrawer());
      return 'ok';
    });
    return out;
  });

  t('export-config', async () => {
    const out: Json = {};
    const run = async (label: string, answer: unknown, state: Json, drawer = true) => {
      rec.calls = [];
      rec.apiAnswers = { exportGitGraphRepoConfig: answer };
      const body = drawer ? withDrawer() : Object.assign(document.body, { innerHTML: '' });
      await call('gitGraphExportRepoConfig', { id: 'p1' }, state, body);
      out[label] = { html: norm(drawer ? document.getElementById('gg-settings-drawer') : null), calls: rec.calls };
    };
    await run('ok', { ok: true }, makeState());
    await run('error', { ok: false, error: 'No <permission>' }, makeState());
    await run('notAvailable', { ok: false }, makeState());
    await run('null', null, makeState());
    await run('noRepo', { ok: true }, makeState({ selectedRepo: null }));
    await run('noDrawer', { ok: true }, makeState(), false);
    return out;
  });

  t('trust-prompt', async () => {
    const out: Json = {};
    const run = async (label: string, over: { file?: unknown; decision?: unknown; config?: unknown; stillActive?: boolean; connected?: boolean; selected?: string; shown?: boolean; twice?: boolean; noDialogs?: boolean }) => {
      rec.calls = [];
      rec.consoleErrors = [];
      rec.active = over.stillActive !== false;
      rec.dialogAnswers = { gitGraphShowTrustRepoConfigDialog: over.decision };
      rec.apiAnswers = { readProjectFile: over.file === undefined ? { ok: true, content: JSON.stringify({ customDisplayName: 'Team', issueLinking: { regex: 'x' }, other: 1 }) } : over.file };
      setPage(over.noDialogs === undefined ? {} : { noDialogs: over.noDialogs });
      const state = makeState({ repoConfig: over.config === undefined ? { trustedExternalConfig: false } : over.config, selectedRepo: over.selected || '/work/shop', trustPromptShownFor: over.shown ? new Set(['/work/shop']) : undefined });
      const body = withDrawer();
      if (over.connected === false) body.remove();
      await call('gitGraphMaybePromptTrust', { id: 'p1' }, state, body, REPOS[0]);
      if (over.twice) await call('gitGraphMaybePromptTrust', { id: 'p1' }, state, body, REPOS[0]);
      await flush();
      out[label] = { calls: rec.calls, shown: plain(state.trustPromptShownFor), errors: plain(rec.consoleErrors) };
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
    rec.calls = [];
    out.noRepo = await call('gitGraphMaybePromptTrust', { id: 'p1' }, makeState(), withDrawer(), null);
    out.optional = [await call('gitGraphOptionalDialog', 'gitGraphShowTrustRepoConfigDialog', { a: 1 }, 'b'), await call('gitGraphOptionalDialog', 'doesNotExist', 1), plain(rec.consoleErrors)];
    out.detect = await call('gitGraphDetectExternalConfigSummary', REPOS[0]);
    return out;
  });

  t('code-review', async () => {
    const out: Json = {};
    const run = async (label: string, state: Json, fn: () => unknown) => {
      rec.calls = [];
      let result: unknown;
      try {
        result = await fn();
      } catch (e) {
        result = { threw: fieldsIn(e).name };
      }
      await flush();
      out[label] = { result: plain(result), state: plain(state), calls: rec.calls };
    };
    rec.apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...fieldsIn(patch) } }) };
    const detailsOf = (hash: string) => ({ mode: 'single', kind: 'commit', hash });
    let state: Json = makeState({ detailsData: detailsOf('abc'), codeReview: null });
    await run('hydrateNone', state, () => call('gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('abc'), repoConfig: { codeReview: { abc: { reviewedPaths: ['a.js', 'b.js'], startedAt: 111 } } } });
    await run('hydrateRecord', state, () => call('gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, codeReview: { key: 'x' } });
    await run('hydrateUncommitted', state, () => call('gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('r1:abc'), detailsSlice: { repoConfig: { codeReview: { abc: { startedAt: 5 } } } } });
    await run('hydrateSlice', state, () => call('gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('abc'), repoConfig: undefined });
    await run('hydrateNoConfig', state, () => call('gitGraphHydrateCodeReviewForDetails', state));
    state = makeState({ detailsData: detailsOf('abc') });
    await run('start', state, () => call('gitGraphStartCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ detailsData: { mode: 'single', kind: 'uncommitted', hash: '#uncommitted' } });
    await run('startNoKey', state, () => call('gitGraphStartCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ detailsData: detailsOf('abc'), codeReview: { key: 'abc', reviewedPaths: new Set(['a.js']), startedAt: 9 }, repoConfig: { codeReview: { abc: {}, keep: { reviewedPaths: [] } } } });
    await run('end', state, () => call('gitGraphEndCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ codeReview: null });
    await run('endNone', state, () => call('gitGraphEndCodeReview', { id: 'p1' }, state, withDrawer()));
    state = makeState({ codeReview: { key: 'abc', reviewedPaths: new Set(), startedAt: 9 } });
    await run('setReviewed', state, () => call('gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), { filePath: 'a.js', reviewed: true }));
    await run('setNotReviewed', state, () => call('gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), { filePath: 'a.js', reviewed: false }));
    await run('setNoPath', state, () => call('gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), { filePath: '', reviewed: true }));
    state = makeState({ codeReview: null });
    await run('setNoReview', state, () => call('gitGraphSetFileReviewed', { id: 'p1' }, state, withDrawer(), { filePath: 'a.js', reviewed: true }));
    state = makeState({ codeReview: { key: 'abc', reviewedPaths: new Set(['done.js']), startedAt: 1 } });
    await run('markActive', state, () => call('gitGraphMarkFileReviewedIfActive', { id: 'p1' }, state, withDrawer(), 'a.js'));
    await run('markAlready', state, () => call('gitGraphMarkFileReviewedIfActive', { id: 'p1' }, state, withDrawer(), 'done.js'));
    await run('markNoPath', state, () => call('gitGraphMarkFileReviewedIfActive', { id: 'p1' }, state, withDrawer(), ''));
    state = makeState({ detailsData: detailsOf('abc'), detailsPath: '/work/api', slices: new Map([['/work/api', { branchSelection: 'all' }]]) });
    await run('persistOther', state, () => call('gitGraphPersistCodeReview', { id: 'p1' }, state, 'abc', { reviewedPaths: ['z'], startedAt: 2 }));
    state = makeState({ detailsData: detailsOf('abc') });
    await run('persistDelete', state, () => call('gitGraphPersistCodeReview', { id: 'p1' }, state, 'abc', null));
    state = makeState({ detailsData: detailsOf('abc') });
    await run('persistNoDetailsFns', state, () => call('gitGraphPersistCodeReview', { id: 'p1' }, state, 'abc', { reviewedPaths: [] }));
    const controls = (data: unknown, review: unknown) => normHtml(String(invoke(markup, 'gitGraphCodeReviewControlsHtml', { detailsData: data, codeReview: review })));
    out.controls = [controls({ mode: 'single', kind: 'uncommitted', hash: '#uncommitted' }, null), controls(detailsOf('abc'), null), controls(detailsOf('abc'), { key: 'abc' }), controls(detailsOf('abc'), { key: 'other' }), controls(null, null)];
    // The button: Start when no review runs, End when one does.
    const host = document.createElement('div');
    host.innerHTML = '<button id="gg-code-review-toggle">x</button>';
    document.body.appendChild(host);
    state = makeState({ detailsData: detailsOf('abc'), codeReview: null });
    call('gitGraphWireCodeReviewControls', { id: 'p1' }, state, withDrawer(), host);
    await run('wireStart', state, () => first(host, '#gg-code-review-toggle').click());
    await run('wireEnd', state, () => first(host, '#gg-code-review-toggle').click());
    out.wireNone = call('gitGraphWireCodeReviewControls', { id: 'p1' }, state, withDrawer(), document.createElement('div'));
    return out;
  });
  t(
    'code-review-no-plain',
    () => [
      call('gitGraphCodeReviewKeyFor', { mode: 'single', kind: 'commit', hash: 'r1:abc' }),
      call('gitGraphCodeReviewKeyFor', { mode: 'compare', fromHash: 'r0:a', toHash: 'r1:b' }),
      call('gitGraphCodeReviewView', { a: 1 }),
      (() => {
        const s = { repoConfig: { codeReview: { abc: { startedAt: 1 } } }, detailsData: { mode: 'single', kind: 'commit', hash: 'abc' } };
        call('gitGraphHydrateCodeReviewForDetails', s);
        return s;
      })(),
    ],
    { noPlain: true, noDetails: true },
  );
});
