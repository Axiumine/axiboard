// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that starts takes the place of what is on screen, unless who asked says not to: an Overview that was composed and
// not saved is asked about first. The collaborators are doubles; state is the real one.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
// First: it doubles what open-session works with.
import { endSessionStart, prepareSessionStart, sessionApi, sessionDoubles } from '../../../../testing/open-session-kit';

import { launchNewSession, openSession } from './open-session';
import { pendingSessions } from './state';

beforeEach(prepareSessionStart);
afterEach(endSessionStart);

describe('a new session', () => {
  test.each<[string, { isUnsaved: boolean; focus: boolean; isLeft: boolean }, { asked: number; started: number }]>([
    ['with nothing unsaved, it starts at once', { isUnsaved: false, focus: true, isLeft: false }, { asked: 0, started: 1 }],
    ['behind what is on screen, it starts at once', { isUnsaved: true, focus: false, isLeft: false }, { asked: 0, started: 1 }],
    ['the Overview was saved or given up, it starts', { isUnsaved: true, focus: true, isLeft: true }, { asked: 1, started: 1 }],
    ['the user stays, nothing starts', { isUnsaved: true, focus: true, isLeft: false }, { asked: 1, started: 0 }],
  ])('%s', async (_name, { isUnsaved, focus, isLeft }, { asked, started }) => {
    sessionDoubles.isOverviewUnsaved.mockReturnValue(isUnsaved);
    sessionDoubles.leaveOverview.mockResolvedValue(isLeft);
    const id = await launchNewSession({ projectPath: '/p' }, null, { focus });
    expect(sessionDoubles.leaveOverview).toHaveBeenCalledTimes(asked);
    expect(sessionApi.openTerminal).toHaveBeenCalledTimes(started);
    expect(pendingSessions.size).toBe(started);
    expect(typeof id).toBe(started ? 'string' : 'undefined');
    expect(sessionDoubles.showSession).toHaveBeenCalledTimes(started && focus ? 1 : 0);
  });
});

test.each([
  [undefined, 1],
  [{}, 1],
  [{ isShown: true }, 1],
  [{ isShown: false }, 0],
])('a session that is resumed (%o) comes on screen %i times', async (how, shown) => {
  await openSession({ sessionId: 's1', projectPath: '/p', messageCount: 3 }, null, how);
  expect(sessionApi.openTerminal).toHaveBeenCalledTimes(1);
  expect(sessionDoubles.showSession).toHaveBeenCalledTimes(shown);
});
