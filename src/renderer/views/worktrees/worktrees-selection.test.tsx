// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Removing several worktrees at once: what can be ticked, the confirmation that names each, what each removal asks
// for, and the outcome of every one.
// Run: npx vitest run src/renderer/views/worktrees/worktrees-selection
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { must } from '../../../../testing/cov24-helpers';
import { unchecked } from '../../../../testing/stand-in';
import { pointWorktreesPageFrom, resetWorktreesPage } from '../../../../testing/worktrees-page';
import { mountIsland, unmountIsland } from '../../app/mount';
import { wtPickable, WtPickingContext, wtPickedRows, wtPickShown, wtTogglePicked } from './worktrees-pick';
import type { WtPickState } from './worktrees-pick';
import { wtRemoveManyDialog } from './worktrees-selection';
import type { WtRemoveHost } from './worktrees-selection';
import type { Worktree } from './worktrees-list';
import { WtSelectionBar, WtTopActions } from './WtTopBar';
import { WorktreeRow } from './WorktreesList';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireProjects } from '../../app/wire/projects';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireProjects();
wireShell();

const wt = (name: string, extra: Partial<Worktree> = {}): Worktree => ({ path: `/work/app.worktrees/${name}`, branch: name, exists: true, ...extra });

const all = (): Worktree[] => [wt('main', { path: '/work/app', isMain: true }), wt('clean', { attached: true }), wt('dirty', { dirty: true }), wt('held', { locked: true, lockReason: 'on a drive' }), wt('broken'), wt('unmerged'), wt('gone', { exists: false, branch: null, detached: true, head: 'abcdef123456' })];

function state(picked: string[] | null = all().map((w) => w.path)): WtPickState {
  return {
    repositories: [{ id: 'r', name: 'app', mainPath: '/work/app', worktrees: all() }],
    picked: picked && new Set(picked),
  };
}

function hostFor(tab: WtPickState, preRemoveCmd: string | undefined = 'make clean') {
  return {
    state: Object.assign(tab, { dialogOpen: false, settings: preRemoveCmd ? { preRemoveCmd } : null }),
    setNotice: vi.fn<WtRemoveHost['setNotice']>(),
    reload: vi.fn<WtRemoveHost['reload']>(),
    sessions: (): Map<string, { sessionId: string }[]> => new Map([['/work/app.worktrees/clean', [{ sessionId: 's1' }]]]),
  } satisfies WtRemoveHost;
}

const answers: Record<string, unknown> = {
  broken: { error: 'The pre-remove command exited with code 1: the worktree was kept', output: 'no such target' },
  unmerged: { ok: true, branch: 'unmerged', branchError: 'not fully merged\nhint' },
  clean: { ok: true, branch: 'clean', branchDeleted: true },
};
const removeWorktree = vi.fn((_id: string, path: string): Promise<unknown> => Promise.resolve(answers[path.split('/').pop() ?? ''] ?? { ok: true }));

beforeEach(() => {
  pointWorktreesPageFrom(() => unchecked<Record<string, unknown>>(window));
  Reflect.set(window, 'api', { platform: 'linux', removeWorktree });
  removeWorktree.mockClear();
});
afterEach(() => {
  resetWorktreesPage();
  Reflect.deleteProperty(window, 'api');
  document.body.innerHTML = '';
});

const dialog = () => document.querySelector<HTMLElement>('.wt-dialog');
const confirm = () => document.querySelector<HTMLButtonElement>('.add-project-add-btn');
/** Run `fn` as React expects, and let what it started go on. */
const settle = (fn: () => void) =>
  act(async () => {
    fn();
    await Promise.resolve();
  });
const click = (selector: string) =>
  settle(() => {
    document.querySelector<HTMLElement>(selector)?.click();
  });

describe('ticking worktrees', () => {
  it('never takes the main checkout, the project folder or a bare repository', () => {
    expect(wtPickable(wt('a', { isMain: true }))).toBe(false);
    expect(wtPickable(wt('a', { projectFolder: true }))).toBe(false);
    expect(wtPickable(wt('a', { bare: true }))).toBe(false);
    expect(wtPickable(wt('a'))).toBe(true);
  });

  it('keeps only the ticked ones that are still there', () => {
    expect(wtPickedRows(state(null))).toEqual([]);
    expect(wtPickedRows({ repositories: null, picked: new Set(['/x']) })).toEqual([]);
    expect(wtPickedRows({ repositories: [{ id: 'r', name: 'r', mainPath: '/r' }], picked: new Set(['/x']) })).toEqual([]);
    expect(wtPickedRows(state(['/work/app', '/work/app.worktrees/dirty', '/old'])).map((row) => row.wt.branch)).toEqual(['dirty']);
  });

  it('ticks and unticks one, and ticks every row shown', () => {
    const tab = state([]);
    wtTogglePicked(tab, '/work/app.worktrees/dirty');
    expect(wtPickedRows(tab).map((row) => row.wt.path)).toEqual(['/work/app.worktrees/dirty']);
    wtTogglePicked(tab, '/work/app.worktrees/dirty');
    expect(tab.picked?.size).toBe(0);
    tab.query = 'held';
    wtPickShown({ id: 'p' }, tab);
    expect(wtPickedRows(tab).map((row) => row.wt.path)).toEqual(['/work/app.worktrees/held']);
    tab.query = '';
    tab.picked = null;
    wtPickShown({ id: 'p' }, tab);
    expect(wtPickedRows(tab)).toHaveLength(6);
    tab.settings = { collapsedGroups: ['r'] };
    tab.picked = null;
    wtPickShown({ id: 'p' }, tab);
    expect([...wtPickedRows(tab)]).toEqual([]);
    tab.query = 'nothing like this';
    wtPickShown({ id: 'p' }, tab);
    expect([...wtPickedRows(tab)]).toEqual([]);
  });
});

describe('removing the ticked worktrees', () => {
  it('asks nothing when none is ticked', async () => {
    await wtRemoveManyDialog({ id: 'p' }, hostFor(state([])));
    expect(dialog()).toBeNull();
  });

  it('names every one of them and removes nothing when cancelled', async () => {
    const tab = state();
    const host = hostFor(tab);
    let done: Promise<void> | undefined;
    await settle(() => {
      done = wtRemoveManyDialog({ id: 'p' }, host);
    });
    const names = [...document.querySelectorAll('.wt-remove-list li b')].map((node) => node.textContent);
    expect(names).toEqual(['clean', 'dirty', 'held', 'broken', 'unmerged', 'abcdef12']);
    const text = dialog()?.textContent ?? '';
    expect(text).toContain('Remove 6 worktrees?');
    expect(text).toContain('1 running session here will lose its folder.');
    expect(text).toContain('1 running · attached to the project');
    expect(text).toContain('locked: on a drive');
    expect(text).toContain('folder missing');
    expect(text).toContain('make clean');
    expect(confirm()?.textContent).toBe('Remove 4 worktrees');
    await click('.add-project-cancel-btn');
    await done;
    expect(removeWorktree).not.toHaveBeenCalled();
    expect(host.setNotice).not.toHaveBeenCalled();
  });

  it('keeps the changed and the locked unless ticked, goes on after a failure and reports each', async () => {
    const tab = state();
    const host = hostFor(tab);
    let done: Promise<void> | undefined;
    await settle(() => {
      done = wtRemoveManyDialog({ id: 'p' }, host);
    });
    await click('#wt-rm-branch');
    await click('.add-project-add-btn');
    await done;
    expect(removeWorktree).toHaveBeenCalledTimes(4);
    expect(removeWorktree).toHaveBeenCalledWith('p', '/work/app.worktrees/clean', { unlock: false, force: false, deleteBranch: true });
    const notice = must(host.setNotice.mock.calls[0]?.[0]);
    expect(notice.kind).toBe('error');
    expect(notice.text).toBe('Removed 3 of 6 worktrees');
    expect(notice.output?.split('\n')).toEqual([
      'app · clean: removed with its branch',
      'app · dirty: kept, uncommitted changes',
      'app · held: kept, locked',
      'app · broken: kept, The pre-remove command exited with code 1: the worktree was kept',
      'no such target',
      'app · unmerged: removed, but the branch stays: not fully merged',
      'app · abcdef12: removed',
    ]);
    expect(tab.picked).toBeNull();
    expect(host.reload).toHaveBeenCalledTimes(1);
  });

  it('discards changes and unlocks only the ones shown so', async () => {
    const host = hostFor(state(['/work/app.worktrees/dirty', '/work/app.worktrees/held']));
    let done: Promise<void> | undefined;
    await settle(() => {
      done = wtRemoveManyDialog({ id: 'p' }, host);
    });
    expect(confirm()?.disabled).toBe(true);
    await click('#wt-rm-force');
    expect(confirm()?.textContent).toBe('Remove 1 worktree');
    await click('#wt-rm-unlock');
    await click('.add-project-add-btn');
    await done;
    expect(removeWorktree.mock.calls.map((call) => call.at(2))).toEqual([
      { unlock: false, force: true, deleteBranch: false },
      { unlock: true, force: false, deleteBranch: false },
    ]);
    expect(host.setNotice.mock.calls[0]?.[0]).toMatchObject({ kind: 'ok', text: 'Removed 2 of 2 worktrees' });
  });

  it('offers only the boxes that matter, and counts the sessions', async () => {
    const tab: WtPickState = { repositories: [{ id: 'r', name: 'app', mainPath: '/work/app', worktrees: [wt('loose', { branch: null, detached: true, locked: true })] }], picked: new Set(['/work/app.worktrees/loose']) };
    const host = { ...hostFor(tab, ''), sessions: () => new Map([['/work/app.worktrees/loose', [{ sessionId: 's1' }, { sessionId: 's2' }]]]) };
    let done: Promise<void> | undefined;
    await settle(() => {
      done = wtRemoveManyDialog({ id: 'p' }, host);
    });
    const text = dialog()?.textContent ?? '';
    expect(text).toContain('2 running sessions here will lose their folder.');
    expect(text).not.toContain('first.');
    expect(document.querySelector('#wt-rm-branch')).toBeNull();
    expect(document.querySelector('.wt-remove-list .wt-check-help')?.textContent).toBe('locked · 2 running');
    await click('.add-project-cancel-btn');
    await done;
  });

  it('speaks of bookmarks on Mercurial, and says "failed" when nothing says why', async () => {
    removeWorktree.mockResolvedValueOnce({});
    const host = hostFor(state(['/work/app.worktrees/clean']));
    let done: Promise<void> | undefined;
    await settle(() => {
      done = wtRemoveManyDialog({ id: 'hg:p' }, host);
    });
    expect(dialog()?.textContent).toContain('Also delete their bookmarks');
    await click('.add-project-add-btn');
    await done;
    expect(host.setNotice.mock.calls[0]?.[0]).toMatchObject({ output: 'app · clean: kept, failed' });
  });
});

describe('the selection in the tab', () => {
  const mount = async (node: Parameters<typeof mountIsland>[1]) => {
    const slot = document.body.appendChild(document.createElement('div'));
    await settle(() => {
      mountIsland(slot, node, { sync: true });
    });
    return {
      slot,
      done: () =>
        settle(() => {
          unmountIsland(slot);
        }),
    };
  };

  it('has a box on the rows that can be removed, and none on the main one', async () => {
    const toggle = vi.fn();
    const picking = { picked: new Set(['/work/app.worktrees/dirty']), toggle };
    const view = await mount(
      <WtPickingContext.Provider value={picking}>
        <WorktreeRow wt={wt('dirty')} rowKey="w0" />
        <WorktreeRow wt={wt('main', { isMain: true })} rowKey="w1" />
      </WtPickingContext.Provider>,
    );
    const boxes = view.slot.querySelectorAll<HTMLInputElement>('input.wt-pick');
    expect(boxes).toHaveLength(1);
    expect(must(boxes[0]).checked).toBe(true);
    await settle(() => {
      must(boxes[0]).click();
    });
    expect(toggle).toHaveBeenCalledWith('/work/app.worktrees/dirty');
    await view.done();
  });

  it('has a bar with the count, only while picking', async () => {
    const calls = { onAll: vi.fn(), onClear: vi.fn(), onRemove: vi.fn(), onCancel: vi.fn() };
    const off = await mount(<WtSelectionBar state={state(null)} {...calls} />);
    expect(off.slot.textContent).toBe('');
    await off.done();
    const none = await mount(<WtSelectionBar state={state([])} {...calls} />);
    expect(none.slot.textContent).toContain('0 selected');
    expect(none.slot.querySelector<HTMLButtonElement>('#wt-pick-remove')?.disabled).toBe(true);
    await none.done();
    const some = await mount(<WtSelectionBar state={state(['/work/app.worktrees/dirty'])} {...calls} />);
    for (const id of ['#wt-pick-all', '#wt-pick-clear', '#wt-pick-none', '#wt-pick-remove', '#wt-pick-cancel']) await click(id);
    expect(calls.onAll).toHaveBeenCalledTimes(1);
    expect(calls.onClear).toHaveBeenCalledTimes(1);
    expect(calls.onRemove).toHaveBeenCalledTimes(1);
    expect(calls.onCancel).toHaveBeenCalledTimes(1);
    await some.done();
  });

  it('has a Select button beside the others', async () => {
    const calls = { onNew: vi.fn(), onMerged: vi.fn(), onPrune: vi.fn(), onSelect: vi.fn(), onRefresh: vi.fn(), onSettings: vi.fn() };
    const view = await mount(<WtTopActions projectId="p" hasRepos picking={false} {...calls} />);
    for (const id of ['#wt-new', '#wt-merged', '#wt-prune', '#wt-select', '#wt-refresh', '#wt-settings']) await click(id);
    for (const call of Object.values(calls)) expect(call).toHaveBeenCalledTimes(1);
    await view.done();
  });
});
