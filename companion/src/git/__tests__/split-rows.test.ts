// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it } from '@jest/globals';

import type { DiffLine } from '../model';
import { splitRows } from '../split-rows';

const line = (kind: DiffLine['kind'], text: string) => ({ kind, text }) as DiffLine;

it('pairs what was removed with what was added, and keeps context on both sides', () => {
  const rows = splitRows([line('hunk', '@@'), line('context', ' a'), line('del', '-b'), line('del', '-c'), line('add', '+B'), line('context', ' d'), line('add', '+e')]);
  expect(rows.map((row) => (row.kind === 'both' ? row.line.text : [row.left?.text ?? null, row.right?.text ?? null]))).toEqual(['@@', [' a', ' a'], ['-b', '+B'], ['-c', null], [' d', ' d'], [null, '+e']]);
});

it('starts another change at a removal after an addition', () => {
  const rows = splitRows([line('add', '+a'), line('del', '-b')]);
  expect(rows).toHaveLength(2);
});
