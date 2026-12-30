// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chain a raw terminal session is opened through (session-launch.ts): a project or session window wraps the
// function the page calls, and every caller goes through the last wrapper.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { getOpenRawTerminalSession, openRawTerminalSession, wrapOpenRawTerminalSession } from './session-launch';
import type { OpenRawTerminalSessionFn } from './session-launch';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireShell();
wireTerminal();

const original = getOpenRawTerminalSession();
afterEach(() => {
  wrapOpenRawTerminalSession(() => original);
});

describe('wrapOpenRawTerminalSession', () => {
  test('from now on every caller goes through the wrapper, which gets the one it replaced', async () => {
    const inner = vi.fn<OpenRawTerminalSessionFn>().mockResolvedValue({ ok: true });
    wrapOpenRawTerminalSession(() => inner);
    expect(getOpenRawTerminalSession()).toBe(inner);
    const session = { sessionId: 's1', projectPath: '/work' };
    await expect(openRawTerminalSession(session)).resolves.toEqual({ ok: true });
    expect(inner).toHaveBeenLastCalledWith(session);
    await openRawTerminalSession(session, { show: false });
    expect(inner).toHaveBeenLastCalledWith(session, { show: false });
    const outer = vi.fn<OpenRawTerminalSessionFn>().mockResolvedValue({ ok: false, error: 'later' });
    let seen: OpenRawTerminalSessionFn | null = null;
    wrapOpenRawTerminalSession((current) => {
      seen = current;
      return outer;
    });
    expect(seen).toBe(inner);
    await expect(openRawTerminalSession(session)).resolves.toEqual({ ok: false, error: 'later' });
  });
});
