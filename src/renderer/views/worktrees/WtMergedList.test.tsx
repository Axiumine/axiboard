// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WtMergedList (React) draws what wtMergedListHtml (the string twin the goldens
// compare with the legacy file) writes: the same DOM, the same ticked boxes.
// Run: npx vitest run src/renderer/views/worktrees/WtMergedList
/// <reference types="node" />
import { expect, test } from 'vitest';
import { mountIsland } from '../../app/mount';
import { WtMergedList } from './WtMergedList';
import { wtMergedListHtml } from './worktrees-changes';
import { golden } from '../../../../testing/golden-api';
import { setInnerHtml } from '../../../../testing/test-dom';
import type { WtMergedResult } from './worktrees-changes';
import type { LiveSession, WorktreeRepo } from './worktrees-list';
const norm = (n: Node) => golden.normalizeHtml(n, { inner: true });
test('the React list is the string list', () => {
  const repo: WorktreeRepo = { id: 'r', name: 'shop', mainPath: '/work/demo/shop', worktrees: [] };
  const results: WtMergedResult[] = [
    { base: 'main <x>', worktrees: [] },
    {
      base: 'main',
      worktrees: [
        { path: '/work/demo/shop.worktrees/a', branch: 'a<1>', eligible: true },
        { path: '/work/demo/shop.worktrees/b', branch: 'b', eligible: false, reason: 'locked "x"' },
        { path: '/work/demo/shop.worktrees/c', branch: 'c', eligible: true, fresh: true },
        { path: '/work/demo/shop.worktrees/d', branch: 'd', eligible: true },
        { path: '/work/demo/shop.worktrees/e', branch: 'e', eligible: true, mergedBy: 'content', head: 'abc' },
        { path: '/work/demo/shop.worktrees/f', branch: 'f', eligible: true, mergedBy: 'pull-request', pullRequest: 12, head: 'abc' },
      ],
      note: 'Pull requests could not be checked: <offline>',
    },
    { base: 'main', worktrees: [], note: 'Pull requests could not be checked: offline' },
  ];
  const live = new Map<string, LiveSession[]>([['/work/demo/shop.worktrees/d', [{ sessionId: 's' }]]]);
  for (const r of results)
    for (const l of [undefined, live]) {
      const a = document.createElement('div');
      setInnerHtml(a, wtMergedListHtml(r, repo, l, '/work/demo'));
      const b = document.createElement('div');
      document.body.appendChild(b);
      mountIsland(b, <WtMergedList result={r} repo={repo} {...(l && { live: l })} homeDir="/work/demo" />, { sync: true });
      expect(norm(b)).toBe(norm(a));
      const ia = [...a.querySelectorAll('input')].map((i) => i.checked),
        ib = [...b.querySelectorAll('input')].map((i) => i.checked);
      expect(ib).toEqual(ia);
    }
});

test('a branch that the history does not show as merged says how it is known, and what could not be checked is said below', () => {
  const at = document.body.appendChild(document.createElement('div'));
  const result: WtMergedResult = {
    base: 'main',
    note: 'Pull requests could not be checked: offline',
    worktrees: [
      { path: '/w/a', branch: 'a', eligible: true, mergedBy: 'content' },
      { path: '/w/b', branch: 'b', eligible: true, mergedBy: 'pull-request', pullRequest: 12 },
      { path: '/w/c', branch: 'c', eligible: true },
    ],
  };
  mountIsland(at, <WtMergedList result={result} repo={{ id: 'r', name: 'shop', mainPath: '/w/shop', worktrees: [] }} />, { sync: true });
  const notes = [...at.querySelectorAll('.wt-check-help')].map((el) => el.textContent);
  expect(notes[0]).toContain('its changes are in main already');
  expect(notes[1]).toContain('merged by pull request #12');
  expect(notes[2]).not.toMatch(/merged|already/);
  expect([...at.querySelectorAll('input')].every((box) => box.checked)).toBe(true);
  expect(at.querySelector('.add-project-hint')?.textContent).toBe('Pull requests could not be checked: offline');
});
