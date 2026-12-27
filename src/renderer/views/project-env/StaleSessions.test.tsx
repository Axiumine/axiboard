// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The running sessions listed under the rules of the Preload tab when a local.sh changed (StaleSessions.tsx): main says which,
// and each has a Restart session.
// Run: npx vitest run src/renderer/views/project-env/StaleSessions.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deferred } from '../../../../testing/test-dom';
import { partly } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';

const h = vi.hoisted(() => ({
  restartSession: vi.fn<(id: string, how: object) => Promise<{ ok: true } | { ok: false; error: string }>>(),
  confirm: vi.fn<(message: string) => boolean>(),
  alert: vi.fn<(message: string) => void>(),
}));
vi.mock('../../app/shell/restart-session', () => ({ restartSession: h.restartSession }));
vi.mock('../../ui/overlay-target', () => ({ confirmOnTarget: h.confirm, alertOnTarget: h.alert }));

import { StaleSessions } from './StaleSessions';

type Restart = { sessions: { sessionId: string; title: string }[]; openCode: number; unread: { message: string }[] };
const api = { readOverviewSource: vi.fn(), onOverviewSourceChanged: vi.fn(() => () => {}) };
const answer = (value: Partial<Restart>) => ({ state: 'ready', readAt: 1, value: { sessions: [], openCode: 0, unread: [], ...value } });
const TWO = answer({
  sessions: [
    { sessionId: 'a', title: 'Fix the parser' },
    { sessionId: 'b', title: '' },
  ],
});

/** A project of its own for each test: the window keeps what it read of one. */
let projects = 0;
async function draw(): Promise<string> {
  const id = `p${++projects}`;
  render(<StaleSessions projectId={id} />);
  await act(async () => {
    await Promise.resolve();
  });
  return id;
}
const listed = () => [...document.querySelectorAll('.ws-env-stale-row span')].map((row) => row.textContent);
const buttons = () => screen.getAllByRole<HTMLButtonElement>('button', { name: 'Restart session' });
const press = (at = 0) =>
  act(async () => {
    fireEvent.click(must(buttons()[at]));
    await Promise.resolve();
  });

beforeEach(() => {
  vi.resetAllMocks();
  h.confirm.mockReturnValue(true);
  h.restartSession.mockResolvedValue({ ok: true });
  api.readOverviewSource.mockResolvedValue(TWO);
  api.onOverviewSourceChanged.mockReturnValue(() => {});
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
});

describe('what is listed', () => {
  test('the sessions main tells, by title', async () => {
    const id = await draw();
    expect(api.readOverviewSource).toHaveBeenCalledWith(id, 'restart', { force: false });
    expect(listed()).toEqual(['Fix the parser', 'New session']);
    expect(screen.getByRole('status').textContent).toContain('local.sh changed.');
  });

  test('with none to restart, nothing is drawn', async () => {
    api.readOverviewSource.mockResolvedValue(answer({}));
    await draw();
    expect(document.querySelector('.ws-env-stale')).toBeNull();
  });

  test('OpenCode sessions, and what could not be read, are said even with none to restart', async () => {
    api.readOverviewSource.mockResolvedValue(answer({ openCode: 1, unread: [{ message: 'No access.' }] }));
    await draw();
    const text = screen.getByRole('status').textContent;
    expect(text).toContain('OpenCode sessions are not listed');
    expect(text).toContain('Could not tell every session to restart: No access.');
    expect(text).not.toContain('local.sh changed.');
  });
});

describe('Restart session', () => {
  test('asks, restarts the session on screen, and reads the list again; until then no other can be pressed', async () => {
    const id = await draw();
    const restarted = deferred<{ ok: true }>();
    h.restartSession.mockReturnValueOnce(restarted.promise);
    await press();
    expect(h.confirm).toHaveBeenCalledWith(expect.stringContaining('It stops now'));
    expect(h.restartSession).toHaveBeenCalledWith('a', { isShown: true });
    expect(buttons().map((button) => button.disabled)).toEqual([true, true]);
    api.readOverviewSource.mockResolvedValue(answer({ sessions: [{ sessionId: 'b', title: 'Second' }] }));
    await act(async () => {
      restarted.resolve({ ok: true });
      await restarted.promise;
    });
    expect(api.readOverviewSource).toHaveBeenLastCalledWith(id, 'restart', { force: true });
    await vi.waitFor(() => {
      expect(buttons().map((button) => button.disabled)).toEqual([false]);
    });
    expect(listed()).toEqual(['Second']);
    expect(h.alert).not.toHaveBeenCalled();
  });

  test('refused, it does nothing', async () => {
    await draw();
    h.confirm.mockReturnValue(false);
    await press(1);
    expect(h.restartSession).not.toHaveBeenCalled();
    expect(buttons().map((button) => button.disabled)).toEqual([false, false]);
  });

  test('a session that could not be restarted says why, and can be tried again', async () => {
    await draw();
    h.restartSession.mockResolvedValueOnce({ ok: false, error: 'The session did not stop.' });
    await press();
    expect(h.alert).toHaveBeenCalledWith('The session did not stop.');
    await vi.waitFor(() => {
      expect(buttons().map((button) => button.disabled)).toEqual([false, false]);
    });
  });
});
