// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A layout drawn without the sessions not listed: which of its dividers is which.
import { expect, test } from 'vitest';
import { savedPath } from './tile-missing';
import type { TileNode } from './tile-layout-model';

const leaf = (id: string): TileNode => ({ session: id });
const row = (a: TileNode, b: TileNode): TileNode => ({ split: 'row', ratio: 0.5, a, b });
const listed = (id: string): boolean => id !== 'x';

test('a split with a side left out takes no step of the drawn path, above the divider or below it', () => {
  const two = row(leaf('c'), leaf('d'));
  // Drawn as row(row(a, b), row(c, d)).
  const saved = row(row(row(leaf('a'), leaf('b')), leaf('x')), row(leaf('x'), two));
  expect(savedPath(saved, listed, [])).toEqual([]);
  expect(savedPath(saved, listed, ['a'])).toEqual(['a', 'a']);
  expect(savedPath(saved, listed, ['b'])).toEqual(['b', 'b']);
});
