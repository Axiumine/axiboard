// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { SelectionBar } from '@/components/worktrees/SelectionBar';
import type { Worktree, WorktreeRepository } from '../model';
import { keptFor, pickable, pickedNotes, pickedRows, removeMany, setPicked, togglePicked, useWorktreePicks, type Remove } from '../selection';

const wt = (name: string, extra: Partial<Worktree> = {}) => ({ path: `/work/app.worktrees/${name}`, branch: name, exists: true, ...extra }) as Worktree;
const list = [wt('main', { isMain: true }), wt('clean'), wt('dirty', { dirty: true }), wt('held', { locked: true }), wt('broken'), wt('unmerged'), wt('silent')];
const repos = [
  { id: 'r', name: 'app', mainPath: '/work/app', worktrees: list },
  { id: 's', name: 'empty', mainPath: '/work/empty' },
] as WorktreeRepository[];
const everything = list.map((w) => w.path);
const off = { unlock: false, force: false, deleteBranch: false };

describe('ticking worktrees', () => {
  it('never takes the main checkout, the project folder or a bare repository', () => {
    expect([wt('a', { isMain: true }), wt('a', { projectFolder: true }), wt('a', { bare: true }), wt('a')].map(pickable)).toEqual([false, false, false, true]);
  });

  it('keeps those still there, and ticks and unticks', () => {
    expect(pickedRows(repos, null)).toEqual([]);
    expect(pickedRows(undefined, everything)).toEqual([]);
    expect(pickedRows(repos, [...everything, '/gone'])).toHaveLength(6);
    expect(togglePicked(['a'], 'b')).toEqual(['a', 'b']);
    expect(togglePicked(['a', 'b'], 'a')).toEqual(['b']);
    setPicked('p', ['a']);
    expect(useWorktreePicks.getState().byProject.p).toEqual(['a']);
    setPicked('p', null);
  });

  it('says why one stays and what there is to know of it', () => {
    expect(keptFor(wt('a', { locked: true }), off)).toBe('locked');
    expect(keptFor(wt('a', { dirty: true }), off)).toBe('uncommitted changes');
    expect(keptFor(wt('a', { locked: true, dirty: true }), { ...off, unlock: true, force: true })).toBe('');
    expect(pickedNotes(wt('a'), 0)).toBe('');
    expect(pickedNotes(wt('a', { dirty: true, locked: true, lockReason: 'usb', exists: false, attached: true }), 2)).toBe('uncommitted changes · locked: usb · folder missing · 2 running · attached to the project');
    expect(pickedNotes(wt('a', { locked: true }), 0)).toBe('locked');
  });
});

describe('removing the ticked worktrees', () => {
  const answers: Record<string, object> = {
    clean: { ok: true, branchDeleted: true },
    broken: { error: 'The pre-remove command failed', output: 'no target' },
    unmerged: { ok: true, branchError: 'not fully merged\nhint' },
    silent: {},
  };
  const remove = jest.fn<Remove>(async (path) => (answers[path.split('/').pop() ?? ''] ?? { ok: true }) as never);

  it('goes on after a failure and reports each, keeping what was not turned on', async () => {
    const seen: string[] = [];
    const outcome = await removeMany(pickedRows(repos, everything), { ...off, deleteBranch: true }, remove, ({ wt: w }) => seen.push(w.branch ?? ''));
    expect(seen).toHaveLength(6);
    expect(remove.mock.calls[0]).toEqual(['/work/app.worktrees/clean', { unlock: false, force: false, deleteBranch: true }]);
    expect(outcome.kind).toBe('error');
    expect(outcome.text).toBe('Removed 2 of 6 worktrees');
    expect(outcome.output.split('\n')).toEqual([
      'app · clean: removed with its branch',
      'app · dirty: kept, uncommitted changes',
      'app · held: kept, locked',
      'app · broken: kept, The pre-remove command failed',
      'no target',
      'app · unmerged: removed, but the branch stays: not fully merged',
      'app · silent: kept, failed',
    ]);
  });

  it('forces and unlocks only the ones shown so', async () => {
    remove.mockClear();
    const outcome = await removeMany(pickedRows(repos, [list[2].path, list[3].path]), { unlock: true, force: true, deleteBranch: false }, remove, () => {});
    expect(remove.mock.calls.map((call) => call[1])).toEqual([
      { unlock: false, force: true, deleteBranch: false },
      { unlock: true, force: false, deleteBranch: false },
    ]);
    expect(outcome).toMatchObject({ kind: 'ok', text: 'Removed 2 of 2 worktrees', output: 'app · dirty: removed\napp · held: removed' });
  });
});

describe('the selection bar', () => {
  it('counts, and offers Remove only when something is ticked', async () => {
    const calls = { onAll: jest.fn(), onClear: jest.fn(), onRemove: jest.fn(), onCancel: jest.fn() };
    const renderer = createRoot();
    const buttons = () => renderer.container.queryAll((node) => node.props.accessibilityRole === 'button' && typeof node.props.accessibilityState === 'object');
    await act(async () => {
      renderer.render(<SelectionBar count={0} {...calls} />);
    });
    expect(JSON.stringify(renderer.container.toJSON())).toContain('Remove…');
    await act(async () => {
      renderer.render(<SelectionBar count={2} {...calls} />);
    });
    expect(JSON.stringify(renderer.container.toJSON())).toContain('Remove 2…');
    expect(buttons().length).toBeGreaterThan(0);
  });
});
