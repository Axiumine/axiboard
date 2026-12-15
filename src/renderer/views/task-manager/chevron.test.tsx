// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chevron of the rows that open: an inline SVG that points right.
import { expect, test } from 'vitest';
import { CHEVRON } from './chevron';

test('the chevron is one SVG with the path of a right-pointing arrow', () => {
  const parsed = new DOMParser().parseFromString(CHEVRON, 'image/svg+xml');
  expect(parsed.documentElement.tagName).toBe('svg');
  expect(parsed.querySelectorAll('path')).toHaveLength(1);
  expect(parsed.querySelector('path')?.getAttribute('d')).toBe('m9 18 6-6-6-6');
});
