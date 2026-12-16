// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import type { Graph, GraphUsage } from '@axiboard/shared/graph-groups';
import { freeable, noGraphsText } from '../graphs';

const usage = (change: Partial<GraphUsage>): GraphUsage => ({ ok: true, measuring: false, measuredAt: 1, graphs: null, totalBytes: null, error: null, ...change });
const graph = (name: string, state: Graph['state']): Graph => ({ name, path: `/work/${name}`, bytes: 10, state, projectId: null, projectName: null, folder: null });

test('without graphs the card says why', () => {
  expect(noGraphsText(null)).toBe('Measuring the code graphs…');
  expect(noGraphsText(usage({ measuring: true }))).toBe('Measuring the code graphs…');
  expect(noGraphsText(usage({ graphs: [] }))).toBe('There are no code graphs on the computer.');
  expect(noGraphsText(usage({ error: { code: 'cbm-missing', message: 'gone' } }))).toContain('codebase-memory-mcp is not installed on the computer');
  expect(noGraphsText(usage({ error: { code: null, message: 'It is busy' } }))).toBe('Could not read the code graphs: It is busy');
});

test('only the graphs whose folder is gone are freed at once', () => {
  expect(freeable([graph('a', 'gone'), graph('b', 'loose'), graph('c', 'project'), graph('d', 'gone')]).map((g) => g.name)).toEqual(['a', 'd']);
});
