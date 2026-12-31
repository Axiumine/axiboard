// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ⋯ menu of a session row: its own items, then the launches of the session.
import { beforeEach, expect, test, vi } from 'vitest';
import type { SidebarSession } from '../types';

const env = vi.hoisted(() => ({
  showJsonlViewer: vi.fn(),
  showMovePopover: vi.fn(),
  showContinueDialog: vi.fn(),
  showResumeSessionDialog: vi.fn(),
  dismissSession: vi.fn(),
  currentLaunchIndex: vi.fn(() => 'index'),
  selectSession: vi.fn(),
  launchMenuItems: vi.fn((): { label: string }[] => [{ label: 'Launched by x' }]),
  isDismissibleSession: undefined as undefined | ((id: string) => boolean),
}));
const running = vi.hoisted(() => ({ ids: new Set<string>() }));
const made = vi.hoisted(() => ({ ids: new Set<string>(), show: vi.fn() }));

vi.mock('./env', () => ({ env }));
vi.mock('../../../state/session-changes', () => ({ hasSessionChanges: (id: string) => made.ids.has(id) }));
vi.mock('../../session-changes/SessionChangesDialog', () => ({ showSessionChanges: made.show }));
vi.mock('./model', () => ({ isSessionRunning: (id: string) => running.ids.has(id) }));

import { sessionMoreMenuItems } from './menu';
import { unchecked } from '../../../../../testing/stand-in';

const session = (extra: Partial<SidebarSession> = {}): SidebarSession => ({ sessionId: 's1', ...extra });
const labels = (items: { label?: string }[]) => items.map((item) => item.label);

beforeEach(() => {
  vi.clearAllMocks();
  running.ids.clear();
  made.ids.clear();
  env.isDismissibleSession = undefined;
  env.launchMenuItems.mockReturnValue([{ label: 'Launched by x' }]);
  window.api = unchecked<typeof window.api>({ writeClipboard: vi.fn() });
});

test('a stopped session menu: resume first, then rename, copy, messages, move, and the launches', () => {
  const anchor = document.createElement('button');
  const rename = vi.fn();
  const s = session();
  const items = sessionMoreMenuItems(s, { anchor, rename });
  expect(labels(items)).toEqual(['Resume with config…', 'Rename session', 'Copy session ID', 'View messages', 'Continue in…', 'Move to project…', 'Link pull request…', 'Launched by x']);
  expect(env.launchMenuItems).toHaveBeenCalledWith(s, 'index', env.selectSession);
  items[0]?.onClick?.();
  items[1]?.onClick?.();
  items[2]?.onClick?.();
  items[3]?.onClick?.();
  items[4]?.onClick?.();
  items[5]?.onClick?.();
  expect(env.showContinueDialog).toHaveBeenCalledWith(s, undefined);
  expect(env.showResumeSessionDialog).toHaveBeenCalledWith(s);
  expect(rename).toHaveBeenCalledOnce();
  expect(window.api.writeClipboard).toHaveBeenCalledWith('s1');
  expect(env.showJsonlViewer).toHaveBeenCalledWith(s);
  expect(env.showMovePopover).toHaveBeenCalledWith(s, anchor);
});

test('a running session has no resume item', () => {
  running.ids.add('s1');
  const items = sessionMoreMenuItems(session(), { anchor: document.body, rename: vi.fn() });
  expect(labels(items)).toEqual(['Rename session', 'Copy session ID', 'View messages', 'Continue in…', 'Move to project…', 'Link pull request…', 'Launched by x']);
});

test('a terminal session has no messages, move or resume', () => {
  const items = sessionMoreMenuItems(session({ type: 'terminal' }), { anchor: document.body, rename: vi.fn() });
  expect(labels(items)).toEqual(['Rename session', 'Copy session ID', 'Launched by x']);
});

test('a session that never started can be dismissed', () => {
  env.isDismissibleSession = (id) => id === 's1';
  env.launchMenuItems.mockReturnValue([]);
  const items = sessionMoreMenuItems(session({ type: 'terminal' }), { anchor: document.body, rename: vi.fn() });
  expect(labels(items)).toEqual(['Rename session', 'Copy session ID', 'Dismiss session']);
  items[2]?.onClick?.();
  expect(env.dismissSession).toHaveBeenCalledWith('s1');
});

test('a session that is not dismissible has no dismiss item', () => {
  env.isDismissibleSession = () => false;
  env.launchMenuItems.mockReturnValue([]);
  const items = sessionMoreMenuItems(session({ type: 'terminal' }), { anchor: document.body, rename: vi.fn() });
  expect(labels(items)).toEqual(['Rename session', 'Copy session ID']);
});

test('a session that changed something in Axiboard shows what, under the name it has', () => {
  made.ids.add('s1');
  for (const [extra, title] of [
    [{ name: 'Mine', aiTitle: 'A' }, 'Mine'],
    [{ aiTitle: 'A title' }, 'A title'],
    [{ summary: 'A summary' }, 'A summary'],
    [{}, 's1'],
  ] as const) {
    const items = sessionMoreMenuItems(session(extra), { anchor: document.body, rename: vi.fn() });
    expect(labels(items).slice(3, 6)).toEqual(['View messages', 'Changes it made', 'Continue in…']);
    items.find((item) => item.label === 'Changes it made')?.onClick?.();
    expect(made.show).toHaveBeenLastCalledWith('s1', title);
  }
});
