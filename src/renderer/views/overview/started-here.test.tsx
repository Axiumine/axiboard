// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which showSession the Overview takes as its own: a session resumed from it, or started while it was open.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { openSessions, pendingSessions } from '../../app/shell/state';
import type { PendingSession } from '../../app/shell/state';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { partly } from '../../../../testing/stand-in';
import { takeStartedHere } from './started-here';

afterEach(() => {
  openSessions.clear();
  pendingSessions.clear();
});

const born = (id: string) => {
  const entry = partly<TerminalEntry>({});
  openSessions.set(id, entry);
  pendingSessions.set(id, partly<PendingSession>({}));
  return entry;
};

describe('takeStartedHere', () => {
  test('a resumed session is taken once, and is no new result of a search', () => {
    const keep = vi.fn();
    const state = { adopted: new Set(['a']), bornHere: new WeakSet<object>() };
    expect(takeStartedHere(state, 'a', { open: true, keep })).toBe(true);
    expect(takeStartedHere(state, 'a', { open: true, keep })).toBe(false);
    expect(keep).not.toHaveBeenCalled();
  });

  test('a session started while the page was open joins the search, and stays while the page is open', () => {
    const keep = vi.fn();
    const state = { adopted: new Set<string>(), bornHere: new WeakSet<object>([born('n')]) };
    born('elsewhere');
    expect(takeStartedHere(state, 'elsewhere', { open: true, keep })).toBe(false);
    expect(takeStartedHere(state, 'n', { open: true, keep })).toBe(true);
    expect(takeStartedHere(state, 'n', { open: true, keep })).toBe(true);
    expect(takeStartedHere(state, 'n', { open: false, keep })).toBe(false);
    expect(keep).toHaveBeenCalledTimes(2);
    expect(keep).toHaveBeenNthCalledWith(1, 'n');
    expect(keep).toHaveBeenNthCalledWith(2, 'n');
    expect(takeStartedHere(state, 'unknown', { open: true, keep })).toBe(false);
  });
});
