// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import type { LiveState } from '../model';
import { stopsFromRow } from '../stop';

const terminal = { type: 'terminal' as const };
const live = (change: Partial<LiveState> = {}): LiveState => ({ busy: false, attention: false, exited: false, starting: false, ...change });

test('a terminal that runs has Stop on its row, whatever it is doing', () => {
  expect(stopsFromRow(terminal, live())).toBe(true);
  expect(stopsFromRow(terminal, live({ busy: true }))).toBe(true);
  expect(stopsFromRow(terminal, live({ attention: true }))).toBe(true);
});

test('one that does not run has none, and a session keeps Stop in its menu', () => {
  expect(stopsFromRow(terminal, undefined)).toBe(false);
  expect(stopsFromRow(terminal, live({ exited: true }))).toBe(false);
  expect(stopsFromRow({}, live({ busy: true }))).toBe(false);
});
