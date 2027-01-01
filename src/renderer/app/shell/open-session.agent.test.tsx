// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The new row of a session of an agent: whose it is from the first moment, and the name it was started with. The
// collaborators are doubles; state is the real one.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
// First: it doubles what open-session works with.
import { endSessionStart, prepareSessionStart, sessionApi } from '../../../../testing/open-session-kit';

import { launchNewSession } from './open-session';
import { pendingSessions, sessionMap } from './state';
import { agentsData } from '../../views/agent-profiles/agents-view-state';
import { partly } from '../../../../testing/stand-in';

beforeEach(prepareSessionStart);
afterEach(endSessionStart);

/** The row a start made. */
async function started(options: Record<string, unknown>) {
  const id = await launchNewSession({ projectPath: '/p' }, options);
  return pendingSessions.get(String(id));
}
const rowOf = async (options: Record<string, unknown>) => {
  await started(options);
  return [...sessionMap().values()].at(-1);
};

describe('the row of a new session', () => {
  beforeEach(() => {
    agentsData.set({ ...agentsData.get(), rows: [partly<ReturnType<typeof agentsData.get>['rows'][number]>({ id: 'a1', name: 'Reviewer' })] });
  });

  test('says the agent it is started with', async () => {
    expect(await rowOf({ agentProfileId: 'a1' })).toMatchObject({ agentId: 'a1', agentName: 'Reviewer' });
    expect(sessionApi.renameSession).not.toHaveBeenCalled();
  });

  test('a fork is of the agent of the session it forks, also when the list does not have it', async () => {
    sessionMap().set('old', partly<NonNullable<ReturnType<ReturnType<typeof sessionMap>['get']>>>({ sessionId: 'old', agentId: 'gone', agentName: 'Old reviewer' }));
    expect(await rowOf({ forkFrom: 'old' })).toMatchObject({ agentId: 'gone', agentName: 'Old reviewer' });
  });

  test('a session with no agent says none', async () => {
    expect(await rowOf({ forkFrom: 'unknown' })).not.toHaveProperty('agentId');
  });

  test('a name given at the start is kept, in place of the first message', async () => {
    const row = await rowOf({ sessionName: 'Why was it changed?' });
    expect(row).toMatchObject({ name: 'Why was it changed?' });
    expect(sessionApi.renameSession).toHaveBeenCalledWith(row?.sessionId, 'Why was it changed?');
  });
});
