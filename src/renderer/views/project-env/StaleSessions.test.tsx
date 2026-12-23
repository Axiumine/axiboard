// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The running sessions listed after a local.sh is saved (StaleSessions.tsx): which ones, and what Restart session does.
// Run: npx vitest run src/renderer/views/project-env/StaleSessions.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  sessions: new Map<string, Record<string, unknown>>(),
  open: new Map<string, { session: Record<string, unknown>; closed?: boolean; shadow?: boolean }>(),
  active: new Set<string>(),
  confirm: vi.fn(() => true), alert: vi.fn(), openSession: vi.fn(() => Promise.resolve()), destroy: vi.fn(),
}));
vi.mock('../../app/shell/open-session', () => ({ openSession: h.openSession }));
vi.mock('../../app/shell/state', () => ({ app: { activePtyIds: h.active }, openSessions: h.open, sessionMap: () => h.sessions }));
vi.mock('../../terminal/terminal-manager', () => ({ destroySession: h.destroy }));
vi.mock('../../ui/overlay-target', () => ({ confirmOnTarget: h.confirm, alertOnTarget: h.alert }));
vi.mock('../../ui/utils', () => ({ cleanDisplayName: (name: string) => name }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession: (s: { project: string }) => ({ project: { id: s.project } }) }) }));

import { StaleSessions, markStaleSessions, resetStaleSessions } from './StaleSessions';

const PROJECT = { id: 'p1', root: '/p' };
const api = { stopSession: vi.fn(), getActiveSessions: vi.fn() };
function add(sessionId: string, extra: Record<string, unknown> = {}, entry: { closed?: boolean; shadow?: boolean } = {}, running = true): void {
  const session = { sessionId, name: `name ${sessionId}`, projectPath: '/p', project: 'p1', ...extra };
  h.sessions.set(sessionId, session);
  h.open.set(sessionId, { session, ...entry });
  if (running) h.active.add(sessionId);
}
const listed = () => [...document.querySelectorAll('.ws-env-stale-row span')].map(row => row.textContent);
const press = async () => { fireEvent.click(screen.getByRole('button', { name: 'Restart session' })); await act(async () => { await vi.runAllTimersAsync(); }); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.confirm.mockReturnValue(true);
  h.sessions.clear();
  h.open.clear();
  h.active.clear();
  resetStaleSessions();
  api.stopSession.mockResolvedValue({ ok: true });
  api.getActiveSessions.mockResolvedValue([]);
  Object.assign(window, { api });
});
afterEach(() => { cleanup(); vi.useRealTimers(); Reflect.deleteProperty(window, 'api'); });

describe('the sessions that are listed', () => {
  test('the running agent sessions of the project: all of them for the project folder\'s file', () => {
    add('a');
    add('b', { projectPath: '/other' });
    add('shell', { type: 'terminal' });
    add('closed', {}, { closed: true });
    add('away', {}, { shadow: true });
    add('stopped', {}, {}, false);
    add('elsewhere', { project: 'p2' });
    markStaleSessions(PROJECT, '/p/local.sh');
    render(<StaleSessions projectId="p1" />);
    expect(listed()).toEqual(['name a', 'name b']);
  });

  test('for an attached folder\'s file, only those started in it', () => {
    add('a');
    add('in', { projectPath: '/libs' });
    add('below', { projectPath: '/libs/x' });
    add('beside', { projectPath: '/libs-2' });
    markStaleSessions(PROJECT, '/libs/local.sh');
    render(<StaleSessions projectId="p1" />);
    expect(listed()).toEqual(['name in', 'name below']);
  });

  test('none for another file, and nothing is drawn', () => {
    add('a');
    markStaleSessions(PROJECT, '/p/notes.md');
    render(<StaleSessions projectId="p1" />);
    expect(document.querySelector('.ws-env-stale')).toBeNull();
  });
});

describe('Restart session', () => {
  beforeEach(() => { add('a'); markStaleSessions(PROJECT, '/p/local.sh'); render(<StaleSessions projectId="p1" />); });

  test('asks, stops the session, waits for it to end and resumes it', async () => {
    api.getActiveSessions.mockResolvedValueOnce(['a']);
    await press();
    expect(api.stopSession).toHaveBeenCalledWith('a');
    expect(api.getActiveSessions).toHaveBeenCalledTimes(2);
    expect(h.destroy).toHaveBeenCalledWith('a', { forgetPersisted: false, preserveHistory: true });
    expect(h.openSession).toHaveBeenCalledWith(h.sessions.get('a'));
    expect(document.querySelector('.ws-env-stale')).toBeNull();
  });

  test('refused, it does nothing', async () => {
    h.confirm.mockReturnValue(false);
    await press();
    expect(api.stopSession).not.toHaveBeenCalled();
    expect(listed()).toEqual(['name a']);
  });

  test('a session that does not stop is not resumed, and it says why', async () => {
    api.stopSession.mockResolvedValueOnce({ ok: false, error: 'still running' });
    await press();
    expect(h.alert).toHaveBeenCalledWith('still running');
    api.getActiveSessions.mockResolvedValue(['a']);
    await press();
    expect(h.alert).toHaveBeenLastCalledWith('The session did not stop, so it was not resumed.');
    expect(h.openSession).not.toHaveBeenCalled();
  });

  test('a failure is said', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.stopSession.mockRejectedValueOnce(new Error('gone'));
    await press();
    expect(h.alert).toHaveBeenCalledWith('Could not restart the session.');
    expect(warn).toHaveBeenCalled();
  });
});
