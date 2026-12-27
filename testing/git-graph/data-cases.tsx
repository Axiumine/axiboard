// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data.ts cases of src/renderer/views/git-graph/state-data.equiv.test.tsx, which runs them (their
// comparisons are in its golden).
import { describe, test } from 'vitest';
import type { GgSlice } from '../../src/renderer/views/git-graph/types';
import { must } from '../must';
import { callLoosely } from './kit';
import { API_GRAPH, GRAPH, G, PROJECT, REPOS, commit, flush, multiSetup, skip } from './state-data-equiv';
import type { Suite } from './state-data-equiv';

export function dataCases({ same }: Suite): void {
  describe('data.ts', () => {
    const infoOk = { getProjectGitInfo: () => ({ ok: true, repositories: REPOS }) };

    test('layout and rows: merged rows, multi rows, recompute, slice helpers', { skip }, async () => {
      await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
          x.selectedRepo = '/work/shop';
        });
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const single = { rows: s.rows, layout: s.layout, children: s.childrenByHash, merged: m.gitGraphMergedRows(s) };
        const multi = m.gitGraphState('p2');
        multiSetup(multi);
        await m.gitGraphLoadGraph(PROJECT, multi, document.body, { reset: true });
        const rows = m.gitGraphMultiRows(multi);
        const sliceA = must(multi.slices.get('/work/shop-api'));
        multi.firstParentOnly = true;
        m.gitGraphRecomputeLayout(multi);
        return {
          single,
          multiRows: rows,
          multi: { rows: multi.rows, layout: multi.layout, held: multi.multiHeld, lists: multi.multiLists, hasMore: multi.hasMore, children: multi.childrenByHash },
          query: [m.gitGraphSliceQuery(multi, sliceA, { skip: 3, limit: 50, refsUnchanged: true }), callLoosely(m.gitGraphSliceQuery, single, sliceA, { skip: 0, limit: 1, refsUnchanged: false })],
          limits: [m.gitGraphPerRepoLimit(multi, 2), m.gitGraphPerRepoLimit(multi, 0), callLoosely(m.gitGraphPerRepoLimit, { initialLoad: 0 }, 5), callLoosely(m.gitGraphPerRepoLimit, { initialLoad: 5000 }, 3)],
          same: [m.gitGraphSameStringSet(['a', 'b'], ['b', 'a']), m.gitGraphSameStringSet(['a'], ['a', 'b']), m.gitGraphSameStringSet(['a', 'c'], ['a', 'b'])],
        };
      });
    });

    test('applying a slice answer: stale, failed, loaded, appended', { skip }, async () => {
      await same({}, ({ m }) => {
        const fresh = (): GgSlice => m.gitGraphNewSlice('/work/shop');
        const out: unknown[] = [];
        const a = fresh();
        a.request = 2;
        out.push(m.gitGraphApplySliceResult(a, 1, GRAPH, true), a);
        out.push(m.gitGraphApplySliceResult(a, 2, { ok: false, error: 'bad' }, true), a.error);
        out.push(m.gitGraphApplySliceResult(a, 2, null, true), a.error);
        out.push(m.gitGraphApplySliceResult(a, 2, GRAPH, true), { ...a });
        out.push(m.gitGraphApplySliceResult(a, 2, { ok: true, commits: [commit('c0', [], '2024-01-01')], uncommitted: null }, false), { ...a });
        const hidden = fresh();
        hidden.request = 1;
        hidden.showUncommittedChangesPref = false;
        out.push(m.gitGraphApplySliceResult(hidden, 1, GRAPH, true), hidden.uncommitted);
        return out;
      });
    });

    test('repository list and loading', { skip }, async () => {
      await same({ responders: infoOk }, async ({ m, state }) => {
        const s = state();
        const out: unknown[] = [m.gitGraphRepoList(PROJECT), m.gitGraphRepoList({ id: 'x' }), m.gitGraphRepoList({ id: 'x', root: '', folders: [{ path: '/a' }, { path: '/a' }] })];
        out.push(await m.gitGraphLoadRepositories(PROJECT, s), s.repositories);
        return out;
      });
      for (const result of [{ ok: false }, { ok: true, repositories: [{ path: '/n', git: false }] }, { error: 'x' }]) {
        await same({ responders: { getProjectGitInfo: () => result } }, async ({ m, state }) => {
          const s = state();
          return [await m.gitGraphLoadRepositories(PROJECT, s), s.repositories];
        });
      }
    });

    test('loading one repository: first load, load more, quiet reload, failures, stale answers', { skip }, async () => {
      const responders = {
        getProjectGitGraph: API_GRAPH,
        getGitGraphRemotes: () => ({ ok: true, remotes: [{ name: 'origin' }] }),
        getGitGraphRepoConfig: () => ({ ok: true, config: { commitsOrder: 'topo' } }),
        getGitGraphGlobalPreferences: () => ({ ok: true, preferences: { initialLoad: 10 } }),
      };
      await same({ responders }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
        });
        const body = document.body;
        const out: unknown[] = [await callLoosely(m.gitGraphLoadGraph, PROJECT, s, body)];
        await flush();
        out.push({ ...s, slices: undefined });
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: false });
        out.push(s.skip, must(s.rawCommits).length);
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: true, keepScroll: true });
        out.push(s.skip, s.loading, s.loadingMore, s.stale);
        s.pendingFocusHash = 'c2';
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: true });
        out.push(s.selectedHash, s.pendingFocusHash);
        s.initialLoad = 0;
        delete s.loadedKey;
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: true });
        out.push(s.loadedKey);
        return out;
      });
      await same({ responders: { getProjectGitGraph: () => ({ ok: false, error: 'nope' }) } }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
        });
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const first = [s.error, s.loading];
        return [first, await callLoosely(m.gitGraphLoadGraph, PROJECT, state(), document.body, {})];
      });
      await same({ responders: { getProjectGitGraph: () => ({ ok: false }) } }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
        });
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        return s.error;
      });
      await same({ responders: { getProjectGitGraph: () => Promise.reject(new Error('exploded')) } }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
        });
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        return [s.error, s.loading];
      });
      await same({ noApi: ['getProjectGitGraph'] }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
        });
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        return s.error;
      });
      // A newer request makes the older answer stale.
      await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
        });
        const first = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const second = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        await Promise.all([first, second]);
        return [s.request, s.rows];
      });
    });

    test('focus pending: found, load more, give up, other repository', { skip }, async () => {
      await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const s = state(multiSetup);
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const out: unknown[] = [];
        m.gitGraphFocusPending(PROJECT, s, document.body);
        s.pendingFocusHash = 'a1';
        s.pendingFocusRepo = '/work/shop-api';
        m.gitGraphFocusPending(PROJECT, s, document.body);
        out.push([s.pendingFocusHash, s.selectedHash, s.focusTries]);
        s.pendingFocusHash = 'zzz';
        s.pendingFocusRepo = '/work/shop';
        s.hasMore = true;
        s.loadingMore = false;
        for (let i = 0; i < 8; i += 1) {
          m.gitGraphFocusPending(PROJECT, s, document.body);
          await flush();
          out.push([s.pendingFocusHash, s.focusTries]);
          s.pendingFocusHash = s.pendingFocusHash || 'zzz';
        }
        s.pendingFocusHash = 'zzz';
        s.hasMore = false;
        m.gitGraphFocusPending(PROJECT, s, document.body);
        out.push([s.pendingFocusHash, s.focusTries]);
        return out;
      });
    });

    test('loading several repositories: first, more, quiet, reload one, failures', { skip }, async () => {
      const responders = {
        getProjectGitGraph: API_GRAPH,
        getGitGraphRemotes: (_id: unknown, p: unknown) => ({ ok: true, remotes: [{ name: `origin-of-${String(p).split('/').pop()}` }] }),
        getGitGraphRepoConfig: (_id: unknown, p: unknown) => ({ ok: true, config: { path: p } }),
        getGitGraphGlobalPreferences: () => ({ ok: true, preferences: {} }),
      };
      await same({ responders }, async ({ m, state }) => {
        const s = state(multiSetup);
        const body = document.body;
        const out: unknown[] = [];
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: true });
        await flush();
        out.push({ ...s, slices: [...s.slices] });
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: false });
        out.push(
          s.hasMore,
          s.loadingMore,
          [...s.slices.values()].map((x) => x.rawCommits),
        );
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: true, keepScroll: true });
        await m.gitGraphReloadSlice({ project: PROJECT, state: s, body }, '/work/shop-api', { keepScroll: true });
        await m.gitGraphReloadSlice({ project: PROJECT, state: s, body }, '/work/shop-api', {});
        await m.gitGraphReloadSlice({ project: PROJECT, state: s, body }, '/work/shop', {});
        out.push(s.error, s.stale);
        // Load More with nothing the merge needs more of.
        s.multiLists = [];
        s.multiHeld = {};
        const slices = [...s.slices.values()];
        out.push(await callLoosely(m.gitGraphLoadMoreMulti, { project: PROJECT, state: s, body }, slices, s.request), s.hasMore);
        // The primary is not one that can be shown.
        s.selectedRepo = '/work/shop-docs';
        await m.gitGraphLoadGraph(PROJECT, s, body, { reset: true });
        out.push(s.selectedRepo);
        // A reload of a repository not among the slices is a normal load.
        await m.gitGraphReloadSlice({ project: PROJECT, state: s, body }, '/elsewhere', { keepScroll: false });
        return out;
      });
      // Every repository fails; a stale answer; a slice's config failing.
      await same({ responders: { ...responders, getProjectGitGraph: () => ({ ok: false, error: 'down' }) } }, async ({ m, state }) => {
        const s = state(multiSetup);
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        return [s.error, s.loading];
      });
      await same(
        {
          responders: {
            ...responders,
            getProjectGitGraph: (_id: unknown, p: unknown) => (p === '/work/shop' ? GRAPH : { ok: false, error: 'bad' }),
            getGitGraphRepoConfig: (_id: unknown, p: unknown) => {
              return p === '/work/shop-api' ? Promise.reject(new Error('cfg')) : { ok: false };
            },
          },
        },
        async ({ m, state }) => {
          const s = state(multiSetup);
          await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
          return [s.error, [...s.slices.values()].map((x) => [x.error, x.configLoaded])];
        },
      );
      await same({ responders }, async ({ m, state }) => {
        const s = state(multiSetup);
        const a = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const b = m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        await Promise.all([a, b]);
        return [s.request, s.rows];
      });
      await same({ responders: { ...responders, getProjectGitGraph: () => Promise.reject(new Error('exploded')) } }, async ({ m, state }) => {
        const s = state(multiSetup);
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        return [s.error, s.loading];
      });
    });

    test('still active, stale marks and the refresh after a commit', { skip }, async () => {
      for (const inactive of [false, true]) {
        await same({ inactive, responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
          const out: unknown[] = [m.gitGraphStillActive(PROJECT)];
          m.gitGraphMarkStale('p1');
          m.gitGraphRefreshAfterCommit('p1');
          const s = state((x) => {
            x.repositories = REPOS;
            x.selectedRepo = '/work/shop';
          });
          m.gitGraphMarkStale('p1');
          out.push(s.stale);
          m.gitGraphMarkStale('unknown');
          m.gitGraphRefreshAfterCommit('unknown');
          m.gitGraphRefreshAfterCommit('p1');
          out.push(s.stale);
          const host = document.createElement('div');
          host.id = 'git-workspace-view';
          document.body.appendChild(host);
          s.stale = true;
          m.gitGraphRefreshAfterCommit('p1');
          await flush();
          host.remove();
          out.push(s.stale, s.request);
          // Without the projects view loaded.
          delete G.selectedProject;
          delete G.projectTab;
          delete G.projectGitView;
          out.push(m.gitGraphStillActive(PROJECT));
          m.gitGraphRefreshAfterCommit('p1');
          return out;
        });
      }
    });

    test('the tab entry point: first load, cached paint, stale list, other selection', { skip }, async () => {
      const responders = { ...infoOk, getProjectGitGraph: API_GRAPH, getGitGraphRemotes: () => ({ ok: true, remotes: [] }), getGitGraphRepoConfig: () => ({ ok: false }), getGitGraphGlobalPreferences: () => ({ ok: false }) };
      await same({ responders }, async ({ m }) => {
        const body = document.createElement('div');
        document.body.appendChild(body);
        const out: unknown[] = [];
        localStorage.setItem('gitGraph.ui.p1', JSON.stringify({ selectedRepo: '/work/shop-api', selectedRepos: ['/work/shop-api'], columns: { date: false }, branchSelection: ['dev'], refSort: 'desc', showRemoteBranches: false, order: 'topo' }));
        m.renderProjectGitGraphTab(PROJECT, body);
        out.push(body.innerHTML, body.className);
        await flush();
        const s = m.gitGraphState('p1');
        out.push({ ...s, slices: undefined });
        // Cached: paints again.
        m.renderProjectGitGraphTab(PROJECT, body);
        s.stale = true;
        m.renderProjectGitGraphTab(PROJECT, body);
        await flush();
        // Another selection than what is loaded.
        s.loadedKey = 'elsewhere';
        m.renderProjectGitGraphTab(PROJECT, body);
        await flush();
        out.push(s.loadedKey);
        // A changed repository list: single, then several shown.
        s.repositories = [{ path: '/work/other' }];
        m.renderProjectGitGraphTab(PROJECT, body);
        await flush();
        out.push((s.repositories as { path: string }[]).map((r) => r.path));
        s.repositories = [{ path: '/work/other' }];
        s.selectedRepos = ['/work/shop', '/work/shop-api'];
        s.selectedRepo = '/work/shop';
        s.loadedKey = 'a\nb';
        m.renderProjectGitGraphTab(PROJECT, body);
        await flush();
        out.push(
          (s.repositories as { path: string }[]).map((r) => r.path),
          s.loadedKey,
        );
        body.remove();
        return out;
      });
      // Nothing to show, and the tab left while loading.
      await same({ responders: { getProjectGitInfo: () => ({ ok: true, repositories: [] }) } }, async ({ m, body }) => {
        m.renderProjectGitGraphTab({ id: 'p1', folders: [] }, body);
        await flush();
        return body.innerHTML;
      });
      await same({ responders, inactive: true }, async ({ m, body }) => {
        m.renderProjectGitGraphTab(PROJECT, body);
        await flush();
        return [body.innerHTML, m.gitGraphState('p1').rows];
      });
    });
  });
}
