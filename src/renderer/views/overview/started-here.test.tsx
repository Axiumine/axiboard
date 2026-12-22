// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which showSession the Overview takes as its own: a session resumed from it, or started while it was open.
import { afterEach, describe, expect, test } from 'vitest';
import { openSessions, pendingSessions } from '../../app/shell/state';
import type { PendingSession } from '../../app/shell/state';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { partly } from '../../../../testing/stand-in';
import { takeStartedHere } from './started-here';

afterEach(() => { openSessions.clear(); pendingSessions.clear(); });

const born = (id: string) => {
  const entry = partly<TerminalEntry>({});
  openSessions.set(id, entry);
  pendingSessions.set(id, partly<PendingSession>({}));
  return entry;
};

describe('takeStartedHere', () => {
  test('a resumed session is taken once', () => {
    const state = { adopted: new Set(['a']), bornHere: new WeakSet<object>() };
    expect(takeStartedHere(state, 'a', true)).toBe(true);
    expect(takeStartedHere(state, 'a', true)).toBe(false);
  });

  test('a session started while the page was open stays while it is, and covered it is waited for once', () => {
    const state = { adopted: new Set<string>(), bornHere: new WeakSet<object>([born('n')]) };
    born('elsewhere');
    expect(takeStartedHere(state, 'elsewhere', true)).toBe(false);
    expect(takeStartedHere(state, 'n', true)).toBe(true);
    expect(takeStartedHere(state, 'n', true)).toBe(true);
    expect(takeStartedHere(state, 'n', false)).toBe(false);
    expect(takeStartedHere(state, 'unknown', true)).toBe(false);
  });
});
