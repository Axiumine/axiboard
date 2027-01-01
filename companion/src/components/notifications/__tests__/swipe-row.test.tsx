// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Text } from 'react-native';

import { textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { swipeAction } from '@/notifications/swipe';
import type { NotificationBox } from '@axiboard/shared/notifications-model';
import { SwipeRow } from '../SwipeRow';

type Move = { translationX: number };
type Pan = { update: (move: Move) => void; end: (move: Move, success: boolean) => void };
let mockPan: Pan;
jest.mock('react-native-gesture-handler', () => {
  const Through = ({ children }: { children: React.ReactNode }) => children;
  const pan = () => {
    const made: Pan = { update: () => {}, end: () => {} };
    const gesture: Record<string, unknown> = {};
    for (const name of ['runOnJS', 'activeOffsetX', 'failOffsetY']) gesture[name] = () => gesture;
    gesture.onUpdate = (run: Pan['update']) => ((made.update = run), gesture);
    gesture.onEnd = (run: Pan['end']) => ((made.end = run), gesture);
    mockPan = made;
    return gesture;
  };
  return { Gesture: { Pan: pan }, GestureDetector: Through };
});
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/NumberIcon', () => ({ NumberIcon: () => null }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 384 }));

const onMove = jest.fn((_action: { to: string }) => Promise.resolve());
const draw = async (box: NotificationBox) => {
  const screen = await show(
    <SwipeRow box={box} onMove={onMove}>
      <Text>row</Text>
    </SwipeRow>,
  );
  jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'] });
  return screen;
};
const swipe = async (by: number, success = true) => {
  await act(async () => mockPan.update({ translationX: by }));
  await act(async () => mockPan.end({ translationX: by }, success));
  // Out, then back once the list had the time to be read again.
  await act(async () => jest.runAllTimers());
  await act(async () => jest.runAllTimers());
};

beforeEach(() => {
  onMove.mockClear();
});
afterEach(async () => {
  jest.useRealTimers();
  await unmountAll();
});

describe('a swipe of a notification', () => {
  it('goes to the box beside its own, and never deletes', () => {
    const to = (box: NotificationBox) => [swipeAction(box, -1)?.to ?? null, swipeAction(box, 1)?.to ?? null];
    expect([to('unread'), to('read'), to('archived')]).toEqual([
      [null, 'read'],
      ['unread', 'archived'],
      ['read', null],
    ]);
  });

  it('says where it goes and takes it there once it is far enough', async () => {
    const screen = await draw('read');
    await act(async () => mockPan.update({ translationX: 40 }));
    expect(textsOf(screen)).toEqual(['Archived', 'row']);
    await act(async () => mockPan.update({ translationX: -40 }));
    expect(textsOf(screen)).toEqual(['Unread', 'row']);
    await swipe(-120);
    expect(onMove.mock.calls.map(([action]) => action.to)).toEqual(['unread']);
    await swipe(120);
    expect(onMove.mock.calls.map(([action]) => action.to)).toEqual(['unread', 'archived']);
  });

  it('does nothing when it is short, when the list takes the finger, or with no box on that side', async () => {
    const screen = await draw('unread');
    await swipe(60);
    await swipe(200, false);
    await swipe(-200);
    expect(onMove).not.toHaveBeenCalled();
    expect(textsOf(screen)).toEqual(['row']);
  });
});
