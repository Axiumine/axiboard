// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { Alert, type AlertButton } from 'react-native';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText } from '@/activity/testing/press';
import { OlderRow } from '@/components/sessions/OlderRow';
import { askToArchive, groupOptions } from '../archive-many';
import type { Session } from '../model';
import type { Card, ListGroup } from '../view';

// Archiving many sessions at once: the older ones of a list, and those of one conversation.

const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockRefresh = jest.fn();
jest.mock('@/store/connection', () => ({
  request: (method: string, params: unknown[]) => mockRequest(method, params),
  useConnection: { getState: () => ({ live: { open: { exited: false } }, refreshLive: async () => {} }) },
}));
jest.mock('../refresh', () => ({ refreshSessionLists: () => mockRefresh() }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));

const session = (sessionId: string, over: Partial<Session> = {}) => ({ sessionId, ...over }) as Session;
const card = (id: string, earlier: Session[] = [], over: Partial<Session> = {}) => ({ id, session: session(id, over), earlier, live: false }) as unknown as Card;
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

async function agree() {
  const [, , buttons] = alert.mock.calls.at(-1) as [string, string | undefined, AlertButton[]];
  await act(async () => buttons.find(({ text }) => text === 'Archive')!.onPress!());
}

beforeEach(() => {
  mockRequest.mockReset().mockResolvedValue(null);
  mockRefresh.mockClear();
  alert.mockClear();
});

describe('archiving many sessions', () => {
  it('asks, stops what runs, then archives each, and reads the lists again', async () => {
    askToArchive('Archive both?', [session('open'), session('closed')]);
    expect(mockRequest).not.toHaveBeenCalled();
    await agree();
    expect(mockRequest.mock.calls).toEqual([
      ['stop-session', ['open']],
      ['archive-session', ['open', 1]],
      ['archive-session', ['closed', 1]],
    ]);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('stops at the first that the computer refuses, and says why', async () => {
    for (const refusal of [new Error('Not now.'), 'no']) {
      mockRequest.mockRejectedValueOnce(refusal);
      askToArchive('Archive both?', [session('a'), session('b')]);
      await agree();
    }
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(alert.mock.calls.filter(([title]) => title === 'That did not work').map(([, words]) => words)).toEqual(['Not now.', 'no']);
  });

  it('takes the older ones of a list, with the earlier ones of their conversations, and never what is archived or a terminal', async () => {
    const onShow = jest.fn();
    const renderer = createRoot();
    const cards = [card('a', [session('a1'), session('a2', { archived: 1 } as Partial<Session>)]), card('t', [], { type: 'terminal' } as Partial<Session>)];
    await act(async () => renderer.render(<OlderRow cards={cards} onShow={onShow} />));
    expect(await pressText(renderer, '+ 2 older')).toBe(true);
    expect(onShow).toHaveBeenCalledTimes(1);
    await pressLabel(renderer, 'Archive all older sessions');
    expect(alert.mock.calls[0]![0]).toBe('Archive all 2 older sessions?');
    await agree();
    expect(mockRequest.mock.calls.map(([, [id]]) => id)).toEqual(['a', 'a1']);
    await act(async () => renderer.render(<OlderRow cards={[cards[1]!]} inset={false} onShow={onShow} />));
    expect(await pressLabel(renderer, 'Archive all older sessions')).toBe(false);
    await act(async () => renderer.render(<OlderRow cards={[card('one')]} onShow={onShow} />));
    await pressLabel(renderer, 'Archive all older sessions');
    expect(alert.mock.calls.at(-1)![0]).toBe('Archive all 1 older session?');
    await act(async () => renderer.unmount());
  });

  it('offers the whole group from any session of it', async () => {
    const groups = [{ cards: [card('x')], older: [card('a', [session('a1'), session('a2')])] }] as unknown as ListGroup[];
    expect([groupOptions(groups, null), groupOptions(groups, session('x')), groupOptions(groups, session('unknown'))]).toEqual([[], [], []]);
    for (const id of ['a', 'a2']) expect(groupOptions(groups, session(id))).toEqual([expect.objectContaining({ label: 'Archive all sessions in group…', hint: '3 sessions' })]);
    groupOptions(groups, session('a1'))[0]!.onPress();
    expect(alert.mock.calls.at(-1)![0]).toBe('Archive all 3 sessions in this group?');
    await agree();
    expect(mockRequest.mock.calls.map(([, [id]]) => id)).toEqual(['a', 'a1', 'a2']);
  });
});
