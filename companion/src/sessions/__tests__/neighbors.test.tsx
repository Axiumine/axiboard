// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Text } from 'react-native';

import { pressLabel, textsOf } from '@/activity/testing/press';
import { desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { SessionSwipe } from '@/components/session/SessionSwipe';
import { keptOrder } from '../neighbors';

type Pan = { update: (e: object) => void; end: (e: object, ok: boolean) => void; finalize: () => void };
let mockPan: Pan;
jest.mock('react-native-gesture-handler', () => {
  const Through = ({ children }: { children: React.ReactNode }) => children;
  const pan = () => {
    const made = { update: () => {}, end: () => {}, finalize: () => {} } as Pan;
    const gesture: Record<string, unknown> = {};
    for (const name of ['runOnJS', 'enabled', 'activeOffsetX', 'failOffsetY', 'blocksExternalGesture']) gesture[name] = () => gesture;
    gesture.onUpdate = (run: Pan['update']) => ((made.update = run), gesture);
    gesture.onEnd = (run: Pan['end']) => ((made.end = run), gesture);
    gesture.onFinalize = (run: Pan['finalize']) => ((made.finalize = run), gesture);
    mockPan = made;
    return gesture;
  };
  return { Gesture: { Pan: pan }, GestureDetector: Through, GestureHandlerRootView: Through };
});
jest.mock('@/components/project/SwipeTabs', () => ({ useSwipeTabsGesture: () => null }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
let mockTwoPanes = false;
jest.mock('@/layout/hinge', () => ({ useTwoPanes: () => mockTwoPanes }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const session = (sessionId: string, name: string) => ({ sessionId, name, summary: name, projectPath: '/demo/shop', runtime: 'claude' });
const onStep = jest.fn();
const draw = () => show(createElement(SessionSwipe, { sessionId: 'a', onStep } as unknown as React.ComponentProps<typeof SessionSwipe>, createElement(Text, null, 'header')));

beforeEach(() => {
  newDesktop();
  mockTwoPanes = false;
  onStep.mockClear();
  desktop.state.live = { a: {}, b: {}, c: {} };
  desktop.answers['get-projects'] = () => [{ projectPath: '/demo/shop', sessions: [session('a', 'Cart total'), session('b', 'Wishlist'), session('c', 'Postal codes'), session('closed', 'Old one')] }];
});
afterEach(unmountAll);

describe('the open sessions of a phone', () => {
  it('keeps each in its place while it is open', () => {
    expect(keptOrder(['a', 'b', 'c'], ['d', 'c', 'a'])).toEqual(['a', 'c', 'd']);
  });

  it('says where this one is and goes either way with its buttons', async () => {
    const screen = await draw();
    expect(textsOf(screen)).toContain('1 of 3');
    await pressLabel(screen, 'Next session, Wishlist, 2 of 3');
    expect(onStep).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: 'b' }));
    await pressLabel(screen, 'Previous session, Postal codes, 3 of 3');
    expect(onStep).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: 'c' }));
  });

  it('names where a swipe leads, and goes there only when it is far enough', async () => {
    const screen = await draw();
    await act(async () => mockPan.update({ translationX: -40 }));
    expect(textsOf(screen)).toContain('Wishlist · 2 of 3');
    await act(async () => {
      mockPan.end({ translationX: -40 }, true);
      mockPan.finalize();
    });
    expect(onStep).not.toHaveBeenCalled();
    expect(textsOf(screen)).toContain('1 of 3');
    await act(async () => mockPan.end({ translationX: 120 }, true));
    expect(onStep).toHaveBeenLastCalledWith(expect.objectContaining({ sessionId: 'c' }));
  });

  it('shares its row with what there is to look at', async () => {
    const screen = await show(createElement(SessionSwipe, { sessionId: 'a', onStep, beside: createElement(Text, null, 'to look at') } as unknown as React.ComponentProps<typeof SessionSwipe>, createElement(Text, null, 'header')));
    expect(textsOf(screen)).toEqual(['header', '1 of 3', 'to look at']);
  });

  it('is not there on two panes', async () => {
    mockTwoPanes = true;
    const screen = await draw();
    expect(textsOf(screen)).toEqual(['header']);
  });
});
