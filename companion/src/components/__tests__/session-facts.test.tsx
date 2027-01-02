// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { SessionRow } from '@/components/SessionRow';
import { launchIndex } from '@/sessions/launches';
import type { Folder, RowState, Session } from '@/sessions/model';

// The three lines of a session's row: nothing of what the session is gets lost.

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/store/connection', () => ({ request: jest.fn(), useConnection: (pick: (s: unknown) => unknown) => pick({ live: {} }), useCapability: () => true }));
jest.mock('@/components/session-extras/SessionMarks', () => ({ SessionMarks: () => null }));
jest.mock('@/components/reorder/Reorder', () => ({ ReorderHandle: () => null }));
jest.mock('@/components/SearchStopBar', () => ({ LeaveOutButton: () => null }));

afterEach(unmountAll);

const session = (sessionId: string, over: object = {}) => ({ sessionId, projectPath: '/demo/shop', name: `Session ${sessionId}`, ...over }) as unknown as Session;
const nothing = () => {};

it.each<[RowState, string]>([
  ['attention', 'Needs you'],
  ['busy', 'Working'],
  ['subagent', 'Working'],
  ['unread', 'Unread'],
  ['running', 'Open'],
  ['idle', 'Closed'],
])('says %s in a word', async (state, word) => {
  const row = await show(<SessionRow session={session('a')} state={state} onPress={nothing} onLongPress={nothing} />);
  expect(textsOf(row)).toContain(word);
});

it('says who started the session and how many it started, with its project, track and folder', async () => {
  const middle = session('b', { launchedBy: 'a', launcherId: 'a', agentName: 'Reviewer', messageCount: 4 });
  const launches = launchIndex([{ sessions: [session('a'), middle, session('c', { launchedBy: 'b', launcherId: 'b' })] }] as unknown as Folder[]);
  const row = await show(<SessionRow session={middle} state="busy" project="Fernwood Shop" folder="demo/shop" track={{ name: 'Checkout', fg: '#fff', bg: '#000' }} launches={launches} onPress={nothing} onLongPress={nothing} />);
  const texts = textsOf(row);
  expect(texts).toEqual(expect.arrayContaining(['Working', 'Fernwood Shop', 'Checkout', 'demo/shop', '⇢ 1']));
  expect(texts.some((text) => text.startsWith('↳ Session a'))).toBe(true);
  expect(texts.some((text) => text.includes('4 msgs'))).toBe(true);
});

it('does not say the agent again under its name', async () => {
  const row = await show(<SessionRow session={session('a', { agentName: 'Reviewer' })} state="running" hidesAgent onPress={nothing} onLongPress={nothing} />);
  expect(textsOf(row)).not.toContain('Reviewer');
});
