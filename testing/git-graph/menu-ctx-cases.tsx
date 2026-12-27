// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu-ctx.ts cases of src/renderer/views/git-graph/state-data.equiv.test.tsx, which runs them (their
// comparisons are in its golden).
import { describe, test } from 'vitest';
import { must } from '../must';
import { callLoosely, invoke } from './kit';
import { sanitize } from './sanitize';
import { holder, log } from './equiv-recorder';
import { API_GRAPH, GRAPH, G, PROJECT, REPOS, flush, multiSetup, skip } from './state-data-equiv';
import type { Suite } from './state-data-equiv';
import { fieldsIn } from '../../src/common/unknown-values';

export function menuCtxCases({ same }: Suite): void {
  describe('menu-ctx.ts', () => {
    const targetEl = (attrs: Record<string, string>, href?: string): HTMLElement => {
      const el = document.createElement('a');
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(`data-gg-${k}`, v);
      if (href) el.setAttribute('href', href);
      return el;
    };

    test('branch keys, remotes, file ctx, children', { skip }, async () => {
      await same({}, ({ m, state }) => {
        const s = state((x) => {
          x.refs = GRAPH.refs;
          Object.assign(x, { detailsData: { repoPath: '/work/shop', mode: 'single', kind: 'commit', hash: 'r0:abc', commit: { shortHash: 'abc' }, files: [{ path: 'a.txt', status: 'deleted' }] } });
          x.repositories = REPOS;
          x.selectedRepo = '/work/shop';
        });
        const compare = { ...s, detailsData: { mode: 'compare', toHash: 'r0:#uncommitted', files: [] } };
        return {
          keys: [m.gitGraphAllBranchKeys(s), callLoosely(m.gitGraphAllBranchKeys, { refs: null, repoConfig: null })],
          defaultRemote: [m.gitGraphDefaultRemoteName(null), m.gitGraphDefaultRemoteName([]), m.gitGraphDefaultRemoteName([{ name: 'up' }, { name: 'origin' }]), m.gitGraphDefaultRemoteName([{ name: 'up' }])],
          byLocal: [m.gitGraphRemoteBranchesByLocalName(GRAPH.refs), m.gitGraphRemoteBranchesByLocalName(null)],
          fileCtx: [m.gitGraphBuildFileCtx(s, 'a.txt'), m.gitGraphBuildFileCtx(s, 'missing.txt'), m.gitGraphBuildFileCtx(compare, 'b.txt'), m.gitGraphBuildFileCtx(m.gitGraphState('p9'), 'x')],
          children: m.gitGraphComputeChildren(GRAPH.commits),
          childrenNone: m.gitGraphComputeChildren(null),
        };
      });
    });

    test('toggling a branch and committing selections (single and several repositories)', { skip }, async () => {
      const init = { responders: { getProjectGitGraph: API_GRAPH } };
      await same(init, async ({ m, state }) => {
        const s = state((x) => {
          x.repositories = REPOS;
          x.selectedRepo = '/work/shop';
          x.refs = GRAPH.refs;
          x.rows = [];
        });
        const body = document.body;
        m.gitGraphToggleBranchKey({ project: PROJECT, state: s, body }, 'main', false);
        const afterUnselect = [s.branchSelection];
        m.gitGraphToggleBranchKey({ project: PROJECT, state: s, body }, 'origin/main', true);
        await flush();
        return [afterUnselect, s.branchSelection, localStorage.getItem('gitGraph.ui.p1')];
      });
      await same(init, async ({ m, state }) => {
        const s = state(multiSetup);
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const slice = must(s.slices.get('/work/shop-api'));
        m.gitGraphToggleBranchKey({ project: PROJECT, state: s, body: document.body }, 'dev', true, '/work/shop-api');
        await flush();
        await m.gitGraphCommitSelections({ project: PROJECT, state: s, body: document.body }, 'tags', [
          { path: '/work/shop', next: ['v1'] },
          { path: '/work/shop-api', next: [] },
        ]);
        return [slice.branchSelection, slice.tagSelection, s.tagSelection, s.branchSelection];
      });
    });

    test('populateTargetField and buildMenuCtx for every kind of target', { skip }, async () => {
      await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const s = state(multiSetup);
        s.globalPrefs = { dialogDefaults: { a: 1 }, contextMenuActionsVisibility: { b: false } };
        Object.assign(s, { codeReview: { key: 'k', reviewedPaths: ['a'] } });
        s.checkedHashes = new Set(['r1:x']);
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        Object.assign(s, { detailsData: { repoPath: '/work/shop', mode: 'single', kind: 'commit', hash: 'r0:c3', commit: { shortHash: 'c3' }, files: [{ path: 'a.txt', status: 'added' }] } });
        const out: unknown[] = [];
        const kinds: [Record<string, string>, string?][] = [
          [{ kind: 'commit', hash: 'r0:c3' }],
          [{ kind: 'uncommitted', hash: 'r0:#uncommitted' }],
          [{ kind: 'commit', hash: 'r0:nothing' }],
          [{ kind: 'branch', hash: 'r0:c3', 'ref-name': 'main' }],
          [{ kind: 'branch', 'ref-type': 'remote', hash: 'r0:c3', 'ref-name': 'main', remote: 'origin' }],
          [{ kind: 'remote-branch', hash: 'r0:c3', 'ref-name': 'main', remote: 'origin' }],
          [{ kind: 'tag', hash: 'r0:c3', 'ref-name': 'v1' }],
          [{ kind: 'tag', hash: 'r0:c3', 'ref-name': 'zz' }],
          [{ kind: 'stash', hash: 'r0:s1' }],
          [{ kind: 'stash', hash: 'r0:s9' }],
          [{ kind: 'file', 'file-path': 'a.txt' }],
          [{ kind: 'column-header' }],
          [{ kind: 'link' }, 'https://example.com/x'],
        ];
        for (const [attrs, href] of kinds) {
          const el = targetEl(attrs, href);
          const data = must(m.gitGraphReadTargetData(el));
          const repo = m.gitGraphTargetRepo(s, data);
          out.push(repo);
          if (repo) {
            out.push(m.gitGraphBuildMenuCtx({ project: PROJECT, state: s, body: document.body }, repo, data));
            const noTarget = m.gitGraphBuildMenuCtx({ project: PROJECT, state: s, body: document.body }, repo) as Record<string, unknown>;
            out.push(Object.keys(noTarget));
          }
          const ctx: Record<string, unknown> = {};
          m.gitGraphPopulateTargetField(ctx, s, data, s.slices.get('/work/shop'));
          out.push(ctx);
        }
        m.gitGraphPopulateTargetField({}, s, null);
        return out;
      });
    });

    test('menu ctx callbacks do the same', { skip }, async () => {
      for (const multi of [false, true]) {
        await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
          const s = state((x) => {
            x.repositories = REPOS;
            x.selectedRepo = '/work/shop';
            x.selectedRepos = multi ? ['/work/shop', '/work/shop-api'] : ['/work/shop'];
          });
          await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
          holder.compareBase = { hash: multi ? 'r1:a2' : 'c3', other: 1 };
          const repo = multi ? { path: '/work/shop-api' } : { path: '/work/shop' };
          const ctx = m.gitGraphBuildMenuCtx({ project: PROJECT, state: s, body: document.body }, repo);
          const out: unknown[] = [ctx.compareBase, ctx.head, ctx.localBranches, ctx.selectedBranchKeys, ctx.remotes, ctx.defaultBranch, ctx.hasUntrackedFiles, ctx.codeReview];
          out.push(invoke(ctx, 'isChecked', 'a2'));
          invoke(ctx, 'onColumnVisibilityChange', 'author', false);
          invoke(ctx, 'onCommitsOrderChange', 'topo');
          invoke(ctx, 'onSelectBranch', 'feature/x');
          invoke(ctx, 'onUnselectBranch', 'feature/x');
          invoke(ctx, 'onSelectForCompare', 'a2');
          s.selecting = true;
          invoke(ctx, 'onSelectForCompare', 'a2');
          invoke(ctx, 'onCompare', 'a2');
          invoke(ctx, 'onMarkFileReviewed', 'a.txt', true);
          invoke(ctx, 'onViewDiff', { path: 'a.txt' });
          invoke(ctx, 'onViewFileAtRevision', { path: 'a.txt' });
          invoke(ctx, 'onViewDiffWithWorkingFile', { path: 'a.txt' });
          out.push(await invoke(ctx, 'onOpenFile', { path: 'rel.txt', absolutePath: '/work/shop/rel.txt' }));
          out.push(await invoke(ctx, 'onOpenFile', { path: 'rel.txt' }));
          invoke(ctx, 'onActionError', 'boom');
          invoke(ctx, 'refresh');
          await flush();
          out.push(s.error, s.columns, s.order);
          // onOpenSourceControlView is no longer the legacy one (it opened the
          // Changes view, which is now the Uncommitted Changes' panel): it opens
          // that panel's window, tested in menu-ctx-uncommitted.test.tsx. Its
          // three legacy log entries are taken out of this case's golden.
          return out;
        });
      }
    });

    test('context menu dispatch and open', { skip }, async () => {
      for (const menus of [true, false]) {
        await same({ menus }, ({ m, state }) => {
          const s = state((x) => {
            x.repositories = REPOS;
            x.selectedRepo = '/work/shop';
            x.rows = [{ hash: 'c3', shortHash: 'c3', parents: [], subject: 's' }];
          });
          const out: unknown[] = [];
          const attrsList: Record<string, string>[] = [{ kind: 'commit', hash: 'c3' }, { kind: 'branch', 'ref-type': 'remote', hash: 'c3', 'ref-name': 'main' }, { kind: 'nothing' }, { kind: 'column-header' }];
          for (const attrs of attrsList) {
            const el = targetEl(attrs);
            const data = m.gitGraphReadTargetData(el);
            out.push(m.gitGraphDispatchContextMenu(el, { ctx: 1 }, { x: 1, y: 2 }, data));
            out.push(m.gitGraphDispatchContextMenu(el, { ctx: 1 }, { x: 1, y: 2 }));
            m.gitGraphOpenContextMenu({ project: PROJECT, state: s, body: document.body }, el, { x: 3, y: 4 });
          }
          m.gitGraphOpenContextMenu({ project: PROJECT, state: s, body: document.body }, document.createElement('div'), { x: 0, y: 0 });
          m.gitGraphOpenContextMenu({ project: PROJECT, state: m.gitGraphState('empty'), body: document.body }, targetEl({ kind: 'column-header' }), { x: 0, y: 0 });
          // The menus file's own reader and dispatcher, when it is loaded.
          G.gitGraphReadTargetAttrs = (el: HTMLElement) => ({ kind: el.dataset.ggKind, hash: el.dataset.ggHash || null });
          G.gitGraphShowContextMenu = (el: unknown, ctx: Record<string, unknown>, position: unknown) => {
            log.push(['showMenu', position, Object.keys(fieldsIn(sanitize(ctx)))]);
          };
          m.gitGraphOpenContextMenu({ project: PROJECT, state: s, body: document.body }, targetEl({ kind: 'commit', hash: 'c3' }), { x: 5, y: 6 });
          m.gitGraphOpenContextMenu({ project: PROJECT, state: s, body: document.body }, targetEl({ kind: 'column-header' }), { x: 5, y: 6 });
          delete G.gitGraphReadTargetAttrs;
          delete G.gitGraphShowContextMenu;
          return out;
        });
      }
    });

    test('double click: commit, branch, remote half, several repositories', { skip }, async () => {
      await same({ responders: { getProjectGitGraph: API_GRAPH } }, async ({ m, state }) => {
        const s = state(multiSetup);
        await m.gitGraphLoadGraph(PROJECT, s, document.body, { reset: true });
        const out: unknown[] = [];
        G.gitGraphShowCheckoutCommitDialog = (opts: Record<string, unknown>) => {
          log.push(['checkoutDialog', { ...opts, refresh: typeof opts.refresh }]);
        };
        G.gitGraphRunImmediateAction = (env: Record<string, unknown>, action: string, params: unknown) => {
          log.push(['immediate', { ...env, refresh: '[fn]', onActionError: '[fn]' }, action, params]);
          invoke(env, 'onActionError', 'x');
          invoke(env, 'refresh');
        };
        const ctx = { projectId: 'p1', repoPath: '/work/shop', localBranchNames: new Set(['main']) };
        const clicked: Record<string, string>[] = [
          { kind: 'commit', hash: 'r0:c3' },
          { kind: 'commit', hash: 'r1:a2' },
          { kind: 'commit', hash: 'c3' },
          { kind: 'branch', hash: 'r1:a2', 'ref-name': 'dev' },
          { kind: 'branch', hash: 'c3', 'ref-name': 'main' },
          { kind: 'remote-branch', hash: 'c3', 'ref-name': 'main' },
          { kind: 'remote-branch', hash: 'c3', 'ref-name': 'nope' },
          { kind: 'remote-branch', hash: 'r1:a2', 'ref-name': 'dev' },
          { kind: 'remote-branch', hash: 'r1:a2', 'ref-name': 'main' },
          { kind: 'tag', hash: 'c3', 'ref-name': 'v1' },
        ];
        for (const attrs of clicked) out.push(m.gitGraphHandleDoubleClick({ project: PROJECT, state: s, body: document.body }, targetEl(attrs), ctx));
        out.push(m.gitGraphHandleDoubleClick({ project: PROJECT, state: s, body: document.body }, document.createElement('div'), ctx));
        out.push(m.gitGraphHandleDoubleClick({ project: PROJECT, state: s, body: document.body }, targetEl({ kind: 'branch', hash: 'c3', 'ref-name': 'main' }), { ...ctx, localBranchNames: undefined }));
        await flush();
        delete G.gitGraphShowCheckoutCommitDialog;
        delete G.gitGraphRunImmediateAction;
        // With the dialog and the action not loaded.
        out.push(m.gitGraphHandleDoubleClick({ project: PROJECT, state: s, body: document.body }, targetEl({ kind: 'commit', hash: 'c3' }), ctx));
        out.push(m.gitGraphHandleDoubleClick({ project: PROJECT, state: s, body: document.body }, targetEl({ kind: 'branch', hash: 'c3', 'ref-name': 'main' }), ctx));
        return out;
      });
    });
  });
}
