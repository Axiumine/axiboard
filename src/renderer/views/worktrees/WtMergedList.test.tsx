// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WtMergedList (React) draws what wtMergedListHtml (the string twin the goldens
// compare with the legacy file) writes: the same DOM, the same ticked boxes.
// Run: npx vitest run src/renderer/views/worktrees/WtMergedList
/// <reference types="node" />
import { expect, test } from 'vitest';
import { createRequire } from 'node:module';
import { mountIsland } from '../../app/mount';
import { WtMergedList } from './WtMergedList';
import { wtMergedListHtml } from './worktrees-changes';
const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js');
const norm = (n: Node) => golden.normalizeHtml(n, { inner: true }) as string;
test('the React list is the string list', () => {
  const repo = { id: 'r', name: 'shop', mainPath: '/work/demo/shop', worktrees: [] };
  const results = [
    { base: 'main <x>', worktrees: [] },
    { base: 'main', worktrees: [
      { path: '/work/demo/shop.worktrees/a', branch: 'a<1>', eligible: true },
      { path: '/work/demo/shop.worktrees/b', branch: 'b', eligible: false, reason: 'locked "x"' },
      { path: '/work/demo/shop.worktrees/c', branch: 'c', eligible: true, fresh: true },
      { path: '/work/demo/shop.worktrees/d', branch: 'd', eligible: true },
    ] },
  ];
  const live = new Map([['/work/demo/shop.worktrees/d', [{ sessionId: 's' }]]]);
  for (const r of results) for (const l of [undefined, live]) {
    const a = document.createElement('div'); a.innerHTML = wtMergedListHtml(r as never, repo as never, l as never, '/work/demo');
    const b = document.createElement('div'); document.body.appendChild(b);
    mountIsland(b, <WtMergedList result={r as never} repo={repo as never} live={l as never} homeDir="/work/demo" />, { sync: true });
    expect(norm(b)).toBe(norm(a));
    const ia = [...a.querySelectorAll('input')].map(i => i.checked), ib = [...b.querySelectorAll('input')].map(i => i.checked);
    expect(ib).toEqual(ia);
  }
});
