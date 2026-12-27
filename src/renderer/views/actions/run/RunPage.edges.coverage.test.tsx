// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lines of the job graph when the layout lists an edge whose box is not on the page: that edge is left out, the others drawn.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('./format', async (actual) => {
  const real = await actual<typeof import('./format')>();
  return {
    ...real,
    AM: {
      ...real.AM,
      graphLayout: (...args: Parameters<typeof real.AM.graphLayout>) => {
        const graph = real.AM.graphLayout(...args);
        return { ...graph, edges: [...graph.edges, { from: 'missing', to: 'build' }, { from: 'build', to: 'missing' }] };
      },
    },
  };
});

import { RunPage } from './RunPage';
import type { RunAnswer } from './types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the edges of the graph', () => {
  test('an edge with a missing end draws no line, the real one does', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.push(fn);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    const answer: RunAnswer = {
      run: { id: 1, number: 1, title: 'T', workflow: 'CI', path: 'ci.yml', event: 'push', status: 'completed', conclusion: 'success', sha: 'abcdef1', url: 'https://github.example/run/1' },
      jobs: [
        { id: 1, name: 'build', status: 'completed', conclusion: 'success', labels: [], steps: [] },
        { id: 2, name: 'test', status: 'completed', conclusion: 'success', labels: [], steps: [] },
      ],
      workflow: { jobs: [{ key: 'build' }, { key: 'test', needs: ['build'] }] },
    };
    render(<RunPage answer={answer} tab="summary" canWrite graphOpen={new Set()} zoom={1} now={new Date('2026-01-10T12:00:00Z')} onAct={() => {}} />);
    act(() => {
      frames.splice(0).forEach((fn) => fn(0));
    });
    expect(document.querySelectorAll('.act-graph-edges path')).toHaveLength(1);
  });
});
