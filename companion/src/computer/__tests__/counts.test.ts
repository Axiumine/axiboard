// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { countsLine } from '../counts';

test('the status bar counts as the desktop\'s does', () => {
  const folders = [{ sessions: [1, 2] }, { sessions: [3] }];
  expect(countsLine({ running: 2, folders, projects: [{ status: 'active' }, { status: 'done' }] })).toBe('2 running · 3 sessions · 2 folders · 1 project');
  expect(countsLine({ running: 0, folders, projects: [{ status: 'active' }, { status: 'active' }] })).toBe('3 sessions · 2 folders · 2 projects');
  expect(countsLine({ running: 0, folders: [], projects: [] })).toBe('0 sessions · 0 folders');
});
