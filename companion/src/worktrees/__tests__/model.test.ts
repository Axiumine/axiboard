// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone adds to the shared worktree model (test/shared-worktree-*.test.js has the model itself).
import { expect, test } from '@jest/globals';

import type { LiveState, Session } from '@/sessions/model';
import { mergedChoices, parentFolder, previewTemplate, runningSessionChoices, sessionActivity, visibleRepositories } from '../model';

const running: LiveState = { busy: false, attention: false, exited: false, starting: false };

test('the sessions running in a worktree, the ones that need you first, with their CLI, state and time', () => {
  const now = Date.parse('2026-11-20T12:00:00Z');
  const sessions: Session[] = [
    { sessionId: 'a', projectPath: '/w/a', name: 'Fix the cart', runtime: 'claude', modified: '2026-11-20T11:55:00Z' },
    { sessionId: 'b', projectPath: '/w/a', name: 'Review', runtime: 'codex', modified: '2026-11-20T10:00:00Z' },
    { sessionId: 'c', projectPath: '/w/a', type: 'terminal', modified: '2026-11-20T11:59:00Z' },
  ];
  const live = {
    a: { ...running, busy: true },
    b: { ...running, attention: true },
    c: running,
  };
  const choices = runningSessionChoices(sessions, live, now);
  expect(choices.map((c) => c.title)).toEqual(['Review', 'Fix the cart', 'Terminal']);
  expect(choices[0].hint).toMatch(/^Codex · Needs you · /);
  expect(choices[1].hint).toMatch(/^Claude · Working · /);
  expect(choices[2].hint).toMatch(/^Terminal · Open · /);
  expect(sessionActivity(undefined)).toBe('Open');
  expect(sessionActivity({ ...running, starting: true })).toBe('Starting');
});

test('the shared model takes the arguments of the screens', () => {
  expect(visibleRepositories([], '', 'default')).toEqual([]);
  expect(previewTemplate('$BASE_PATH.worktrees/$REF_NAME', { mainPath: '/w/app' }, 'feature/x', '/p')).toBe('/w/app.worktrees/feature-x');
  expect(mergedChoices({ worktrees: [] }, { mainPath: '/w/app' }, '', new Map())).toEqual([]);
  expect(parentFolder('/w/app.worktrees/beta/')).toBe('/w/app.worktrees');
});
