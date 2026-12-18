// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with, kept on its pending row: the options asked of main, the launch of a session main
// has spawned, the row a session window keeps for a session the main window started for it, and the settings the
// Resume with config form opens with. State is the real one.
import { afterEach, describe, expect, it } from 'vitest';
import { launchOptionsOf, launchSettingsOf, recordRelayedLaunch, startedLaunch } from './launch-record';
import { pendingSessions, sessionMap } from './state';
import type { AppSession } from './state';

afterEach(() => {
  pendingSessions.clear();
  sessionMap().clear();
});

/** A row as the window of a session that main started for it has it: in the session map, with its folder. */
function sessionAt(sessionId: string, runtime = 'claude'): AppSession {
  const session = { sessionId, projectPath: '/work/p', runtime, summary: 'New session' } as unknown as AppSession;
  sessionMap().set(sessionId, session);
  return session;
}

describe('the options a new session is asked of main with', () => {
  it('are the ones given, with the project and the track it is filed in', () => {
    expect(launchOptionsOf({ projectPath: '/p', projectId: 'proj1', trackId: 'tr1' }, { model: 'opus' })).toEqual({ model: 'opus', projectId: 'proj1', trackId: 'tr1' });
    expect(launchOptionsOf({ projectPath: '/p', projectId: 'proj1' }, { model: 'opus' })).toEqual({ model: 'opus', projectId: 'proj1' });
  });

  it('are none of their own for a folder with no project, and the given ones are not changed', () => {
    const given = { model: 'opus' };
    expect(launchOptionsOf({ projectPath: '/p', trackId: 'tr1' }, given)).toEqual({ model: 'opus' });
    expect(launchOptionsOf({ projectPath: '/p' }, null)).toEqual({});
    expect(launchOptionsOf({ projectPath: '/p' })).toEqual({});
    launchOptionsOf({ projectPath: '/p', projectId: 'proj1' }, given);
    expect(given).toEqual({ model: 'opus' });
  });
});

describe('the launch of a session that main has spawned', () => {
  it('is asked again without what main records once: the plan item and the schedule', () => {
    expect(startedLaunch({ model: 'opus', planItem: { itemText: 'x' }, scheduleId: 's1' })).toEqual({ options: { model: 'opus' }, started: true });
    expect(startedLaunch({ planItem: { itemText: 'x' } })).toEqual({ options: null, started: true });
    expect(startedLaunch(null)).toEqual({ options: null, started: true });
  });
});

describe('a session the main window started for this window', () => {
  it('has a row here with its launch, as a start here would have made it', () => {
    const session = sessionAt('s1');
    recordRelayedLaunch('s1', { projectPath: '/work/p', projectId: 'proj1', trackId: 'tr1' }, { model: 'sonnet', effort: 'high', planItem: { itemText: 'x' } });
    expect(pendingSessions.get('s1')).toEqual({
      session,
      projectPath: '/work/p',
      folder: '-work-p',
      launch: { options: { model: 'sonnet', effort: 'high', projectId: 'proj1', trackId: 'tr1' }, started: true },
    });
    expect(pendingSessions.get('s1')?.session).toBe(session);
  });

  it('has a launch with no options when none were asked', () => {
    sessionAt('s1');
    recordRelayedLaunch('s1', { projectPath: '/work/p' }, null);
    expect(pendingSessions.get('s1')?.launch).toEqual({ options: null, started: true });
  });

  it('has no row when this window does not know the session', () => {
    recordRelayedLaunch('gone', { projectPath: '/work/p' }, { model: 'sonnet' });
    expect(pendingSessions.size).toBe(0);
  });
});

describe('the settings the Resume with config form opens with', () => {
  /** A row with a launch, as launchNewSession keeps it. */
  function launched(options: Record<string, unknown> | null): void {
    pendingSessions.set('s1', { session: sessionAt('s1'), projectPath: '/work/p', launch: { options, started: true } });
  }

  it('are the ones the launch chose, of the CLI, and nothing else of the launch', () => {
    launched({ model: 'sonnet', effort: 'high', permissionMode: 'plan', projectId: 'proj1', trackId: 'tr1', runtime: 'claude', planItem: { itemText: 'x' }, initialPrompt: 'go', codexModel: 'gpt' });
    expect(launchSettingsOf('s1', 'claude')).toEqual({ model: 'sonnet', effort: 'high', permissionMode: 'plan' });
    expect(launchSettingsOf('s1', 'codex')).toEqual({ codexModel: 'gpt' });
  });

  it('leave out a value the form does not take, and keep the others', () => {
    launched({ model: 'sonnet', effort: 'enormous', customArgs: null, chrome: 'yes', worktree: true });
    expect(launchSettingsOf('s1', 'claude')).toEqual({ model: 'sonnet', worktree: true });
  });

  it('are none for a session with no launch, with no options, or with no row', () => {
    launched(null);
    expect(launchSettingsOf('s1', 'claude')).toBeUndefined();
    pendingSessions.set('s2', { session: sessionAt('s2'), projectPath: '/work/p' });
    expect(launchSettingsOf('s2', 'claude')).toBeUndefined();
    expect(launchSettingsOf('nobody', 'claude')).toBeUndefined();
  });
});
