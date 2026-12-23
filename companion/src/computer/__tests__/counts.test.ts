// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { countsLine } from '../counts';

test('the status bar counts as the desktop\'s does: the running sessions out of all of them, the archived ones too', () => {
  const folders = [{ sessions: [{}, { archived: 1 }] }, { sessions: [{ archived: 0 }] }];
  const counts = countsLine({ running: 2, folders, projects: [{ status: 'active' }, { status: 'done' }] });
  expect(counts.text).toBe('2/3 sessions · 2 folders · 1 project');
  expect(counts.title).toBe('2 running out of 3 sessions: 2 active, 1 archived');
  expect(countsLine({ running: 0, folders, projects: [{ status: 'active' }, { status: 'active' }] }).text).toBe('0/3 sessions · 2 folders · 2 projects');
});

test('it leaves out the projects when none is active', () => {
  expect(countsLine({ running: 0, folders: [{ sessions: [] }], projects: [] }).text).toBe('0/0 sessions · 1 folder');
});
