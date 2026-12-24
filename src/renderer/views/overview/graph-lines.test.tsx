// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines beside the latest commits: those of the History, in the style and the colours the user gave them there.
import { expect, test, vi } from 'vitest';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { GraphCommit } from '../../../../shared/src/overview/sources-git';
import { gitGraphState } from '../git-graph/state';
import { graphLines, readGraphStyle } from './graph-lines';

const commit = (hash: string, parents: string[], refs: GraphCommit['refs'] = []): GraphCommit => ({ hash, parents, subject: hash, author: 'Ada', at: 0, refs });
const COMMITS = [commit('c', ['a', 'b'], [{ kind: 'head', name: 'main' }]), commit('b', ['a'], [{ kind: 'tag', name: 'v1' }]), commit('a', [])];
const SIZE = { rowHeight: 24, laneWidth: 12 };
const draw = (projectId: string): Element => new DOMParser().parseFromString(graphLines(projectId, COMMITS, SIZE), 'text/html').body;

test('are as high as the rows of the widget, with the commit that is checked out marked', () => {
  const lines = draw('p1');
  expect(lines.querySelector('svg')?.getAttribute('height')).toBe('72');
  expect(lines.querySelectorAll('.gg-node')).toHaveLength(3);
  expect(lines.querySelectorAll('.gg-edge-rounded')).toHaveLength(3);
  expect(lines.querySelectorAll('.gg-node-head')).toHaveLength(1);
});

test('take the style of the History, which is read once', async () => {
  const getGitGraphGlobalPreferences = vi.fn(() => Promise.resolve({ ok: true, preferences: { graphStyle: 'angular', graphColours: ['#123456', '#654321'] } }));
  window.api = partly<typeof window.api>(unchecked({ getGitGraphGlobalPreferences }));
  await readGraphStyle('p2');
  await readGraphStyle('p2');
  expect(getGitGraphGlobalPreferences).toHaveBeenCalledOnce();
  const lines = draw('p2');
  expect(lines.querySelectorAll('.gg-edge-angular')).toHaveLength(3);
  expect(lines.innerHTML).toContain('#123456');
});

test('keep their own when it cannot be read', async () => {
  for (const answer of [() => Promise.resolve({ error: 'busy' }), () => Promise.reject(new Error('It stopped.'))]) {
    window.api = partly<typeof window.api>(unchecked({ getGitGraphGlobalPreferences: answer }));
    await expect(readGraphStyle('p3')).resolves.toBeUndefined();
    expect(gitGraphState('p3')).toMatchObject({ globalPrefs: null, graphStyle: 'rounded' });
  }
});
