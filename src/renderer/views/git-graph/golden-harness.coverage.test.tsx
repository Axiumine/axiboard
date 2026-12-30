// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The harness of the Git Graph goldens (golden-scenarios.ts, golden-drive.ts): the fixtures it builds, the driver a
// scenario's script is given, and the page it opens, with the cases the goldens themselves never take: an unknown
// scenario, answers given as an object, a table that is not there, a menu with no such item.
// Run: npx vitest run src/renderer/views/git-graph/golden-harness.coverage.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterEach, describe, expect, test, vi } from 'vitest';
import { BRANCHES, LINEAR, SCENARIOS, baseResults, commit, detailOf, graphByRepo, graphOf, hashOf } from './golden-scenarios';
import { STEPS, drive, openView } from './golden-drive';
import type { Driver, View } from './golden-drive';
import { first, must } from '../../../../testing/must';
import { golden } from '../../../../testing/git-graph/kit';
import { fieldsIn } from '../../../common/unknown-values';
import { narrowed } from '../../../common/narrow';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

wireGitGraph();

/** The answer of a repository that gave its commits. */
function pageOf<T extends object>(answer: T): Extract<T, { commits: unknown }> {
  if (!holdsCommits(answer)) throw new Error('the repository failed');
  return answer;
}
const holdsCommits = <T extends object>(answer: T): answer is Extract<T, { commits: unknown }> => 'commits' in answer;

afterEach(() => {
  Reflect.deleteProperty(SCENARIOS, 'zzHarness');
  Reflect.deleteProperty(STEPS, 'zzSteps');
  vi.restoreAllMocks();
});

describe('the fixtures', () => {
  test('a commit has its refs and text as asked, and a body only when it is given one', () => {
    const plain = commit('a1', ['b2'], 'Subject', { hours: 2 });
    expect(plain).not.toHaveProperty('body');
    expect(plain).toMatchObject({ hash: hashOf('a1'), parents: [hashOf('b2')], authorName: 'Ada Lovelace', authorEmail: 'ada@example.com', isHead: false });
    expect(plain.refs).toEqual({ heads: [], remotes: [], tags: [] });
    const full = commit('c3', [], 'Other', { hours: 1, author: 'Grace Hopper', email: 'g@example.com', committer: 'Linus T', head: true, body: 'More text', refs: { heads: ['main'] } });
    expect(full).toMatchObject({ body: 'More text', authorName: 'Grace Hopper', authorEmail: 'g@example.com', committerName: 'Linus T', isHead: true });
    expect(full.refs.heads).toEqual(['main']);
  });

  test('the answer for a repository pages by skip and limit, from the start when none is asked', async () => {
    const graph = graphOf(LINEAR);
    const first = pageOf(await graph('p', '/r'));
    expect(first.commits).toHaveLength(LINEAR.length);
    expect(first.hasMore).toBe(false);
    const page = pageOf(await graph('p', '/r', { skip: 1, limit: 2, refsUnchanged: true }));
    expect(page.commits).toHaveLength(2);
    expect(page.hasMore).toBe(true);
    expect(page.refs).toBeNull();
  });

  test('a repository can fail, and the checked-out branch alone is given its upstream', async () => {
    expect(await graphOf(LINEAR, { fail: 'boom' })('p', '/r')).toEqual({ ok: false, error: 'boom' });
    const withUpstream = pageOf(await graphOf(BRANCHES, { upstream: 'origin/main' })('p', '/r'));
    const heads: { isHead: boolean; upstream?: string }[] = must(withUpstream.refs).heads;
    expect(heads.filter((head) => head.upstream).map((head) => head.isHead)).toEqual([true]);
    expect(heads.some((head) => !head.isHead && head.upstream === undefined)).toBe(true);
  });

  test('a path with no answer of its own gets an empty history', async () => {
    const byRepo = graphByRepo({ '/known': graphOf(LINEAR) });
    expect(pageOf(await byRepo('p', '/known', {})).commits).toHaveLength(LINEAR.length);
    expect(pageOf(await byRepo('p', '/unknown', {})).commits).toEqual([]);
  });

  test('the record of a commit has its own body or a default one, and an unknown revision is an error', async () => {
    const detail = detailOf([commit('a1', [], 'S', { hours: 1, body: 'own body' }), commit('b2', [], 'T', { hours: 1 })], []);
    expect(await detail('p', '/r', hashOf('a1'))).toMatchObject({ ok: true, commit: { body: 'own body' }, files: [] });
    expect(fieldsIn(fieldsIn(await detail('p', '/r', hashOf('b2'))).commit).body).toContain('Longer text of the commit.');
    expect(await detail('p', '/r', 'nope')).toEqual({ ok: false, error: 'unknown revision nope' });
  });
});

interface Calls {
  list: unknown[][];
}

/** A view that records what the driver asks of it. */
function fakeView(calls: Calls, options: { stubs?: unknown[] | null; table?: boolean; menu?: string[] } = {}): View {
  const doc = document.implementation.createHTMLDocument('page');
  if (options.table !== false) {
    const root = doc.body.appendChild(doc.createElement('div'));
    root.id = 'r12-git-root';
    root.appendChild(doc.createElement('div')).className = 'gg-table-wrap';
  }
  for (const label of options.menu ?? []) {
    const item = doc.body.appendChild(doc.createElement('div')).appendChild(doc.createElement('div'));
    item.parentElement?.setAttribute('class', 'ctx-menu');
    item.className = 'ctx-item';
    const text = item.appendChild(doc.createElement('span'));
    text.className = 'ctx-label';
    text.textContent = label;
  }
  const win: View['window'] = {
    document: doc,
    Event,
    HTMLElement,
    MouseEvent,
    closeContextMenu: () => {
      calls.list.push(['closeContextMenu']);
    },
  };
  if (options.stubs !== null) win.__ggStubCalls = options.stubs ?? [];
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.list.push([name, ...args]);
      return Promise.resolve(name);
    };
  return {
    window: win,
    document: doc,
    localStorage: { dump: () => ({ 'gitGraph.ui.p1': '{"a":1}', 'gitGraph.raw': 'not json', other: 'x' }) },
    fake: {
      take: () => [
        { method: 'getProjectGitGraph', args: [] },
        { method: 'getUnrelated', args: [] },
        { method: 'writeClipboard', args: ['x'] },
      ],
      setResult: (...args: unknown[]) => {
        calls.list.push(['setResult', ...args]);
      },
    },
    html: () => '<html/>',
    click: record('click'),
    input: record('input'),
    change: record('change'),
    keydown: record('keydown'),
    dispatch: record('dispatch'),
    emit: () => Promise.resolve(2),
    tick: async (ms) => {
      await record('tick')(ms);
    },
    run: (fn: (win: View['window']) => unknown) => Promise.resolve().then(() => fn(win)),
    settle: () => Promise.resolve(),
    close: () => undefined,
  };
}

describe('drive', () => {
  const register = (script: (d: Driver) => Promise<void>) => {
    SCENARIOS.zzHarness = { results: () => ({}), steps: 'zzSteps' };
    STEPS.zzSteps = script;
  };

  test('a scenario that is not there, or whose script is not, is said', async () => {
    await expect(drive(fakeView({ list: [] }), 'zzNone')).rejects.toThrow('no scenario zzNone');
    SCENARIOS.zzHarness = { results: () => ({}), steps: 'zzMissing' };
    await expect(drive(fakeView({ list: [] }), 'zzHarness')).rejects.toThrow('no steps zzMissing');
  });

  test("a snapshot keeps the html, this view's api calls, the stubs of the page and the stored preferences", async () => {
    const stubs = [{ openCommitDialog: [1] }];
    register(async (d) => {
      await d.snap('first');
      await d.snap('second');
    });
    const snapshots = await drive(fakeView({ list: [] }, { stubs }), 'zzHarness');
    expect(snapshots.map((s) => s.step)).toEqual(['first', 'second']);
    expect(snapshots[0]).toMatchObject({
      html: '<html/>',
      stubCalls: [{ openCommitDialog: [1] }],
      localStorage: { 'gitGraph.ui.p1': { a: 1 }, 'gitGraph.raw': 'not json' },
    });
    expect(snapshots[0]?.calls.map((call) => call.method)).toEqual(['getProjectGitGraph', 'writeClipboard']);
    expect(snapshots[1]?.stubCalls).toEqual([]);
  });

  test('a page with no stand-in calls list gives no stub calls', async () => {
    register(async (d) => {
      await d.snap('only');
    });
    const snapshots = await drive(fakeView({ list: [] }, { stubs: null }), 'zzHarness');
    expect(snapshots[0]?.stubCalls).toEqual([]);
  });

  test('the driver hands its calls to the view', async () => {
    const calls: Calls = { list: [] };
    register(async (d) => {
      await d.click('#a');
      await d.input('#b', 'text');
      await d.change('#c', 'v');
      await d.key('Escape');
      await d.key('a', { ctrlKey: true }, '#t');
      await d.dispatch('#d', 'dblclick', {}, 'MouseEvent');
      await d.rightClick('#e');
      await d.tick(50);
      expect(await d.emit('onThing', 1)).toBe(2);
      d.setResult('method', { ok: true });
      await d.closeMenu();
      expect(d.row('a1')).toContain(hashOf('a1'));
      expect(d.row('a1', 'r1')).toContain(`r1:${hashOf('a1')}`);
      expect(d.project.id).toBe('p1');
    });
    await drive(fakeView(calls), 'zzHarness');
    const names = calls.list.map((call) => call[0]);
    expect(names).toEqual(['click', 'input', 'change', 'keydown', 'keydown', 'dispatch', 'dispatch', 'tick', 'setResult', 'closeContextMenu']);
    expect(calls.list[3]).toEqual(['keydown', 'body', 'Escape', undefined]);
    expect(calls.list[6]).toEqual(['dispatch', '#e', 'contextmenu', { clientX: 40, clientY: 60 }, 'MouseEvent']);
  });

  test('a menu item is pressed by its label, and a label the menu does not have lists what it has', async () => {
    const calls: Calls = { list: [] };
    register(async (d) => {
      await d.menuItem('Checkout');
      await expect(d.menuItem('Missing')).rejects.toThrow('no menu item Missing among Checkout | Delete');
    });
    await drive(fakeView(calls, { menu: ['Checkout', 'Delete'] }), 'zzHarness');
    expect(calls.list[0]?.[0]).toBe('click');
  });

  test('the table is scrolled to its end, with its measures standing for that scroll only, and a page with no table says so', async () => {
    register(async (d) => {
      const wrap = first(d.view.document, '.gg-table-wrap');
      let scrolled: number[] | null = null;
      wrap.addEventListener('scroll', () => {
        scrolled = [wrap.scrollTop, wrap.scrollHeight, wrap.clientHeight];
      });
      await d.scrollToEnd();
      expect(scrolled).toEqual([400, 500, 100]);
      expect(Object.keys(wrap)).not.toContain('scrollTop');
    });
    await drive(fakeView({ list: [] }), 'zzHarness');
    register(async (d) => {
      await expect(d.scrollToEnd()).rejects.toThrow('no table to scroll');
    });
    await drive(fakeView({ list: [] }, { table: false }), 'zzHarness');
  });
});

type PanelClass = new () => { open(): unknown; anythingAtAll(): unknown; constructor: unknown };
const isPanelClass = (value: unknown): value is PanelClass => typeof value === 'function';

describe('openView', () => {
  const skip = !!golden.missingDeps();

  test('a scenario that is not there is said', async () => {
    await expect(openView(golden, 'zzNone')).rejects.toThrow('no scenario zzNone');
  });

  test("answers given as an object are the page's, and the stand-in of the plan panel does nothing whatever it is asked", { skip, timeout: 60_000 }, async () => {
    SCENARIOS.zzHarness = { results: baseResults(LINEAR), steps: 'load' };
    const view = await openView(golden, 'zzHarness');
    try {
      expect(view.html('#r12-git-root')).toContain('gg-');
      const Panel = narrowed(view.window.ViewerPanel, isPanelClass, 'ViewerPanel');
      const panel = new Panel();
      expect(panel.open()).toBeUndefined();
      expect(panel.anythingAtAll()).toBeUndefined();
      expect(panel.constructor).toBe(Panel);
      // The page's functions are reachable by their bare names from the test's realm while the view is open.
      expect(typeof Reflect.get(globalThis, 'selectedProject')).toBe('function');
    } finally {
      if (view.unmount) await view.unmount();
      view.close();
    }
  });
});
