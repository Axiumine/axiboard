// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the detached sidebar opens shows in the main window (reveal.ts): an opener called right after a press in the
// sidebar's own window first brings the main window forward; other functions, and a press elsewhere, do not.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { OPENERS, revealFromSidebar, withReveal } from './reveal';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const reveal = vi.fn();
const bridge = { justUsed: vi.fn(() => true) };

beforeEach(() => {
  vi.clearAllMocks();
  bridge.justUsed.mockReturnValue(true);
  Reflect.set(window, 'api', { revealMainFromSidebar: reveal });
  unchecked<{ sidebarBridge?: unknown }>(globalThis).sidebarBridge = bridge;
});
afterEach(() => {
  delete unchecked<{ sidebarBridge?: unknown }>(globalThis).sidebarBridge;
  Reflect.deleteProperty(window, 'api');
});

test("after a press in the sidebar's window the main window comes forward, with the keyboard when asked", () => {
  revealFromSidebar(true);
  revealFromSidebar(false);
  expect(callsOf(reveal)).toEqual([[true], [false]]);
});

test('with no press there, or no sidebar window, the main window stays where it is', () => {
  bridge.justUsed.mockReturnValue(false);
  revealFromSidebar(true);
  delete unchecked<{ sidebarBridge?: unknown }>(globalThis).sidebarBridge;
  revealFromSidebar(true);
  expect(reveal).not.toHaveBeenCalled();
});

test('an opener reveals first, then runs with its arguments and its this; a session opener takes the keyboard, a page does not', () => {
  const calls: unknown[][] = [];
  const open = withReveal('openSession', function (this: unknown, ...args: string[]) {
    calls.push([this, ...args]);
    return 'opened';
  });
  const owner = { open };
  expect(owner.open('s1', 'tab')).toBe('opened');
  expect(reveal).toHaveBeenCalledWith(true);
  expect(calls).toEqual([[owner, 's1', 'tab']]);
  withReveal('openPlan', () => 1)();
  expect(reveal).toHaveBeenLastCalledWith(false);
  expect(Object.keys(OPENERS)).toContain('openPlan');
});

test('a function that is no opener is returned as it is', () => {
  const plain = () => 'plain';
  expect(withReveal('somethingElse', plain)).toBe(plain);
  expect(withReveal('toString', plain)).toBe(plain);
  expect(reveal).not.toHaveBeenCalled();
});
