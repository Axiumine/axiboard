// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// state.ts, helpers.ts, menu-ctx.ts and data.ts against the legacy
// project-git-graph-view.js (lines 28-1133, which they replace): the same
// inputs give the same results, the same window.api calls, the same calls into
// the painting / details / keyboard modules and the same resulting state.
// The legacy source runs with its painting-side functions replaced by the same
// recording stubs the TypeScript modules are mocked with. The legacy files are
// gone (R12a): their results on these scenarios are the goldens in
// testing/golden/r12-equiv/state-data.equiv.json (equiv-golden.ts says how
// they were captured from git history); with the legacy files present
// (GIT_GRAPH_LEGACY_DIR) the test captures them and compares live.
// Run: npx vitest run src/renderer/views/git-graph/state-data.equiv.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test, vi } from 'vitest';
import * as State from './state';
import { must } from '../../../../testing/must';
import { callLoosely } from '../../../../testing/git-graph/kit';
import { equivSuite, REPOS, multiSetup, skip } from '../../../../testing/git-graph/state-data-equiv';
import { dataCases } from '../../../../testing/git-graph/data-cases';
import { menuCtxCases } from '../../../../testing/git-graph/menu-ctx-cases';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

vi.mock('./paint', async () => (await import('../../../../testing/git-graph/equiv-recorder')).paintStandIns());
vi.mock('./table', async () => (await import('../../../../testing/git-graph/equiv-recorder')).tableStandIns());
vi.mock('./details', async () => (await import('../../../../testing/git-graph/equiv-recorder')).detailsStandIns());
vi.mock('./keyboard', async () => (await import('../../../../testing/git-graph/equiv-recorder')).keyboardStandIns());
vi.mock('./watcher', async () => (await import('../../../../testing/git-graph/equiv-recorder')).watcherStandIns());

const suite = equivSuite('state-data.equiv');
const { same, run, eq } = suite;

describe('state.ts', () => {
  test('the state, its defaults and the tab-state map', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const a = state();
      const again = m.gitGraphState('p1');
      const other = m.gitGraphState('p2');
      return { a, sameObject: a === again, differs: a !== other, order: Object.keys(a) };
    });
    // The map is the one object every caller sees.
    State.gitGraphTabState.clear();
    expect(State.gitGraphTabState.get('p1')).toBeUndefined();
    State.gitGraphState('p1');
    expect(State.gitGraphTabState.get('p1')).toBe(State.gitGraphState('p1'));
    expect(State.GG_INITIAL_LOAD).toBe(300);
    expect(State.GG_LOAD_MORE).toBe(100);
  });

  test('gitGraphApi calls the bridge, and degrades when it lacks the method', { skip }, async () => {
    await same({ responders: { getProjectGitInfo: () => ({ ok: true, repositories: [] }) }, noApi: ['getGitGraphRemotes'] }, async ({ m }) => [await m.gitGraphApi('getProjectGitInfo', 'p1'), await m.gitGraphApi('getGitGraphRemotes', 'p1', '/work/shop'), await m.gitGraphApi('nothing')]);
    // No bridge at all.
    for (const impl of eq.capturing ? (['legacy', 'ts'] as const) : (['ts'] as const)) {
      const out = await run(impl, {}, async ({ m }) => {
        const saved: unknown = Reflect.get(window, 'api');
        Reflect.set(window, 'api', undefined);
        const result = await m.gitGraphApi('getProjectGitInfo');
        Reflect.set(window, 'api', saved);
        return result;
      });
      expect(out.value).toEqual([{ error: 'getProjectGitInfo is not available yet' }, []]);
    }
  });

  test('UI prefs: key, save, load, broken storage', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const s = state((x) => {
        x.selectedRepo = '/work/shop';
        x.selectedRepos = ['/work/shop'];
        x.columns = { date: false, author: true, commit: true };
        x.columnWidths = { date: 120 };
        x.branchSelection = ['main'];
        x.tagSelection = 'all';
        x.refSort = 'desc';
        x.showRemoteBranches = false;
        x.order = 'topo';
        x.findOpen = true;
      });
      m.gitGraphSaveUiPrefs('p1', s);
      const loaded = m.gitGraphLoadUiPrefs('p1');
      const none = m.gitGraphLoadUiPrefs('nothing');
      localStorage.setItem(m.gitGraphUiKey('bad'), '{not json');
      const bad = m.gitGraphLoadUiPrefs('bad');
      const failing = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('full');
      });
      let threw = false;
      try {
        m.gitGraphSaveUiPrefs('p1', s);
      } catch {
        threw = true;
      }
      failing.mockRestore();
      return { key: m.gitGraphUiKey('p1'), loaded, none, bad, threw };
    });
  });

  test('repositories shown: selection, shown, multi, keys, tags, rows and views', { skip }, async () => {
    for (const noRepoSelection of [false, true]) {
      await same({ noRepoSelection }, ({ m, state }) => {
        const single = state((s) => {
          s.repositories = REPOS;
          s.selectedRepo = '/work/shop-api';
        });
        const multi = m.gitGraphState('p2');
        multiSetup(multi);
        Object.assign(multi, {
          slices: new Map([
            ['/work/shop', { path: '/work/shop', tag: 'r0', refs: { heads: [] } }],
            ['/work/shop-api', { path: '/work/shop-api', tag: 'r1' }],
          ]),
        });
        multi.detailsData = { repoPath: '/work/shop-api' };
        const empty = m.gitGraphState('p3');
        return {
          selection: [m.gitGraphSelection(single), m.gitGraphSelection(multi), m.gitGraphSelection(empty)],
          shown: [m.gitGraphShownRepos(single), m.gitGraphShownRepos(multi), m.gitGraphShownRepos(empty)],
          isMulti: [m.gitGraphIsMulti(single), m.gitGraphIsMulti(multi), m.gitGraphIsMulti(empty)],
          keys: [m.gitGraphSelectionKey(single), m.gitGraphSelectionKey(multi), m.gitGraphSelectionKey(empty)],
          tags: [m.gitGraphRepoTag(multi, '/work/shop-api'), m.gitGraphRepoTag(multi, '/nowhere')],
          byTag: [m.gitGraphRepoByTag(multi, 'r1'), m.gitGraphRepoByTag(multi, 'r9'), m.gitGraphRepoByTag(multi, null), m.gitGraphRepoByTag(multi, 'x')],
          primary: [m.gitGraphPrimaryRepo(multi), m.gitGraphPrimaryRepo(empty)],
          rowRepo: [m.gitGraphRowRepo(multi, 'r1:abc'), m.gitGraphRowRepo(multi, 'plain'), m.gitGraphRowRepo(multi, 'r7:abc')],
          rowView: [m.gitGraphRowView(multi, 'r1:abc'), m.gitGraphRowView(multi, 'plain') === multi, m.gitGraphRowView(multi, 'r5:abc') === multi],
          viewByPath: [m.gitGraphViewByPath(multi, '/work/shop-api'), m.gitGraphViewByPath(single, '/work/shop') === single],
          details: [m.gitGraphDetailsRepo(multi), m.gitGraphDetailsRepoPath(multi), m.gitGraphDetailsView(multi), m.gitGraphDetailsRepo(single), m.gitGraphDetailsRepoPath(empty)],
          mixed: [m.gitGraphMixedRepos(['r0:a', 'r1:b']), m.gitGraphMixedRepos(['r0:a', 'r0:b']), m.gitGraphMixedRepos(null), m.gitGraphMixedRepos(['a', 'b'])],
        };
      });
    }
  });

  test('slices: new, settings, sync, adopt, mirror', { skip }, async () => {
    await same({}, ({ m, state }) => {
      const s = state((x) => {
        multiSetup(x);
        x.repoConfig = { issueLinking: null };
        x.branchSelection = ['main'];
        x.tagSelection = ['v1'];
        x.showTags = false;
        x.showStashesPref = false;
        x.includeReflogCommits = true;
      });
      const slices = s.slices;
      m.gitGraphSyncSlices(s, m.gitGraphShownRepos(s));
      const afterSync = new Map([...slices].map(([k, v]) => [k, { ...v }]));
      must(slices.get('/work/shop-api')).branchSelection = ['dev'];
      must(slices.get('/work/shop-api')).repoConfig = { x: 1 };
      must(slices.get('/work/shop-api')).refs = { heads: [{ name: 'dev' }] };
      must(slices.get('/work/shop-api')).remotes = [{ name: 'origin' }];
      must(slices.get('/work/shop-api')).rawCommits = [{ hash: 'a1' }];
      s.selectedRepo = '/work/shop-api';
      m.gitGraphAdoptPrimary(s);
      const adopted = { ...s, slices: undefined };
      m.gitGraphSyncSlices(s, [{ path: '/work/shop-api' }]);
      const left = [...slices.keys()];
      s.selectedRepo = 'gone';
      m.gitGraphAdoptPrimary(s);
      m.gitGraphMirrorPrimary(s);
      return {
        fresh: m.gitGraphNewSlice('/x'),
        afterSync,
        adopted,
        left,
        copy: (() => {
          const t: Record<string, unknown> = {};
          callLoosely(m.gitGraphCopySettings, s, t);
          return t;
        })(),
      };
    });
  });
});

describe('helpers.ts', () => {
  test('find matches, escape priority, editable target, target data', { skip }, async () => {
    const rows = [
      { hash: 'abc123', subject: 'Fix Cart', authorName: 'Ada', authorDate: '2025-01-01', commitDate: '2025-01-02', refs: { heads: ['main', { name: 'dev' }], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1'] } },
      { hash: 'r1:def456', sha: 'def456', repoPath: '/work/shop-api', subject: 'Other', refs: undefined },
      { hash: 'zzz', subject: null },
    ];
    await same({}, ({ m }) => {
      const out: unknown[] = [];
      for (const [query, cs] of [
        ['', false],
        ['cart', false],
        ['cart', true],
        ['Cart', true],
        ['main', false],
        ['V1', false],
        ['shop-api', false],
        ['def456', false],
        ['2025-01-02', false],
        ['nothing', false],
      ] as [string, boolean][]) {
        out.push(callLoosely(m.gitGraphFindMatches, rows, query, cs));
      }
      const calls: string[] = [];
      const hook = (name: string, result: boolean) => () => {
        calls.push(name);
        return result;
      };
      out.push(m.gitGraphHandleEscapePriority({ closeDialog: hook('d', true), closeMenu: hook('m', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeDialog: hook('d', false), closeMenu: hook('m', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeDialog: hook('d', false), closeMenu: hook('m', false), closeDetails: hook('x', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeFind: hook('f', true) }));
      out.push(m.gitGraphHandleEscapePriority({ closeFind: hook('f', false) }));
      out.push(m.gitGraphHandleEscapePriority({}));
      const input = document.createElement('input');
      const area = document.createElement('textarea');
      const div = document.createElement('div');
      const editable = { tagName: 'DIV', isContentEditable: true };
      out.push([m.gitGraphIsEditableTarget(null), m.gitGraphIsEditableTarget(input), m.gitGraphIsEditableTarget(area), m.gitGraphIsEditableTarget(div), callLoosely(m.gitGraphIsEditableTarget, editable)]);
      const host = document.createElement('div');
      host.innerHTML = '<span data-gg-kind="branch" data-gg-hash="h1" data-gg-ref-name="main" data-gg-remote="origin" data-gg-ref-type="remote" data-gg-file-path="a/b.txt"><i id="inner"></i></span><b id="plain"></b>';
      out.push([m.gitGraphReadTargetData(host.querySelector('#inner')), m.gitGraphReadTargetData(host.querySelector('#plain')), m.gitGraphReadTargetData(null), callLoosely(m.gitGraphReadTargetData, {})]);
      return { out, calls };
    });
  });
});

menuCtxCases(suite);
dataCases(suite);
