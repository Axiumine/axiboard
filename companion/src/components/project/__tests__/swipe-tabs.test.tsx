// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactNode } from 'react';
import { expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { ProjectTab } from '@/projects/tabs';
import { SwipePane, SwipeTabs, useSwipeHold } from '../SwipeTabs';

// While a widget is dragged in the Overview, the finger that goes sideways with it does not change tab.

type Pan = { isOn: boolean; end: (event: object, isDone: boolean) => void };
let mockPan: Pan;

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: ({ children }: { children: ReactNode }) => children },
  useReducedMotion: () => true,
  useSharedValue: () => ({ get: () => 0, set: () => {} }),
  useAnimatedStyle: () => ({}),
}));
jest.mock('react-native-gesture-handler', () => {
  const Through = ({ children }: { children: ReactNode }) => children;
  const pan = () => {
    const made: Pan = { isOn: true, end: () => {} };
    const same = () => gesture;
    const gesture = {
      made,
      runOnJS: same,
      activeOffsetX: same,
      failOffsetY: same,
      enabled: (isOn: boolean) => {
        made.isOn = isOn;
        return gesture;
      },
      onEnd: (end: Pan['end']) => {
        made.end = end;
        return gesture;
      },
    };
    return gesture;
  };
  return {
    Gesture: { Pan: pan },
    GestureHandlerRootView: Through,
    GestureDetector: ({ gesture, children }: { gesture: { made: Pan }; children: ReactNode }) => {
      mockPan = gesture.made;
      return children;
    },
  };
});

const onChange = jest.fn<(tab: ProjectTab) => void>();
function Grid({ isDragged }: { isDragged: boolean }) {
  useSwipeHold(isDragged);
  return null;
}
const root = createRoot();
const draw = (isDragged: boolean, hasGrid = true) =>
  act(() => {
    root.render(
      <SwipeTabs tabs={[{ key: 'overview' }, { key: 'plan' }]} active="overview" onChange={onChange}>
        {hasGrid ? <Grid isDragged={isDragged} /> : null}
      </SwipeTabs>,
    );
  });
const swipe = () => act(() => mockPan.end({ translationX: -200, translationY: 0, velocityX: -1000 }, true));

it('changes tab with a swipe, but not while something inside is dragged', () => {
  draw(false);
  swipe();
  expect(onChange.mock.calls).toEqual([['plan']]);
  const before = mockPan;
  draw(true);
  expect(mockPan.isOn).toBe(false);
  swipe();
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(before.isOn).toBe(true);
  draw(false);
  expect(mockPan.isOn).toBe(true);
  // What held it is gone before it let go.
  draw(true);
  draw(true, false);
  swipe();
  expect(onChange).toHaveBeenCalledTimes(2);
});

// A tab left behind stays mounted: a picture zoomed there must not hold the swipe on the others.
it('holds the swipe only for the tab in sight', () => {
  const pane = (isShown: boolean) =>
    act(() => {
      root.render(
        <SwipeTabs tabs={[{ key: 'files' }, { key: 'git' }]} active="files" onChange={onChange}>
          <SwipePane isShown={isShown}>
            <Grid isDragged />
          </SwipePane>
        </SwipeTabs>,
      );
    });
  pane(true);
  expect(mockPan.isOn).toBe(false);
  pane(false);
  expect(mockPan.isOn).toBe(true);
  // Back on it, what is still zoomed holds again.
  pane(true);
  expect(mockPan.isOn).toBe(false);
});
