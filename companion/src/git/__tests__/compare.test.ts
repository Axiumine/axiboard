// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { diffRouteAfter } from '../compare';

test('only a diff screen right after the comparison is changed rather than pushed', () => {
  const routes = [
    { key: 'h', name: 'graph' },
    { key: 'c', name: 'compare' },
    { key: 'd', name: 'compare-diff' },
  ];
  expect(diffRouteAfter(routes, 'c')).toBe(routes[2]);
  expect(diffRouteAfter(routes, 'h')).toBeNull();
  expect(diffRouteAfter(routes, 'd')).toBeNull();
  expect(diffRouteAfter(routes, 'missing')).toBeNull();
  expect(diffRouteAfter(routes.slice(0, 2), 'c')).toBeNull();
});
