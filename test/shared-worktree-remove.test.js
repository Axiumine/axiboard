// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { describe, it } = require('node:test');
const { expect } = require('@playwright/test');
const { keptFor, pickable, pickedNotes, pickedRows, removeMany, toggleTick } = require('../shared/src/worktree-remove.ts');

const wt = (name, extra = {}) => ({ path: `/work/app.worktrees/${name}`, branch: name, exists: true, locked: false, ...extra });
const list = [wt('main', { isMain: true }), wt('clean'), wt('dirty', { dirty: true }), wt('held', { locked: true }), wt('broken'), wt('unmerged'), wt('silent')];
const repos = [
  { id: 'r', name: 'app', mainPath: '/work/app', worktrees: list },
  { id: 's', name: 'empty', mainPath: '/work/empty' },
];
const everything = list.map((w) => w.path);
const off = { unlock: false, force: false, deleteBranch: false };

/** A removal that answers by the worktree's name, and keeps what it was asked. */
function remover(answers = {}) {
  const calls = [];
  const remove = async (path, ticks) => {
    calls.push([path, ticks]);
    return answers[path.split('/').pop()] ?? { ok: true };
  };
  return { calls, remove };
}

describe('ticking worktrees', () => {
  it('never takes the main checkout, the project folder or a bare repository', () => {
    expect([wt('a', { isMain: true }), wt('a', { projectFolder: true }), wt('a', { bare: true }), wt('a')].map(pickable)).toEqual([false, false, false, true]);
  });

  it('keeps those still there, and ticks and unticks', () => {
    expect(pickedRows(repos, null)).toEqual([]);
    expect(pickedRows(undefined, everything)).toEqual([]);
    expect(pickedRows(repos, [...everything, '/gone'])).toHaveLength(6);
    expect(toggleTick(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggleTick(['a', 'b'], 'a')).toEqual(['b']);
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
  it('goes on after a failure and reports each, keeping what was not turned on', async () => {
    const { calls, remove } = remover({
      clean: { ok: true, branchDeleted: true },
      broken: { error: 'The pre-remove command failed', output: 'no target' },
      unmerged: { ok: true, branchError: 'not fully merged\nhint' },
      silent: {},
    });
    const seen = [];
    const outcome = await removeMany(pickedRows(repos, everything), { ticks: { ...off, deleteBranch: true }, remove, onItem: ({ wt: w }) => seen.push(w.branch) });
    expect(seen).toHaveLength(6);
    expect(calls[0]).toEqual(['/work/app.worktrees/clean', { unlock: false, force: false, deleteBranch: true }]);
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
    const { calls, remove } = remover();
    const outcome = await removeMany(pickedRows(repos, [list[2].path, list[3].path]), { ticks: { unlock: true, force: true, deleteBranch: false }, remove, onItem: () => {} });
    expect(calls.map((call) => call[1])).toEqual([
      { unlock: false, force: true, deleteBranch: false },
      { unlock: true, force: false, deleteBranch: false },
    ]);
    expect(outcome).toMatchObject({ kind: 'ok', text: 'Removed 2 of 2 worktrees', output: 'app · dirty: removed\napp · held: removed' });
  });
});
