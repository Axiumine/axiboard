// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { ImagePreview } from '../ImagePreview';

type Event = Record<string, number>;
type Gestures = {
  pinch: { onActivate: (event: Event) => void; onUpdate: (event: Event) => void; onDeactivate: () => void };
  drag: { enabled: boolean; enableTrackpadTwoFingerGesture: boolean; onUpdate: (event: Event) => void };
  doubleTap: { numberOfTaps: number; onActivate: (event: Event) => void };
};
let mockGestures: Gestures;
let mockStyle: () => { transform: object[] };
const mockHold = jest.fn<(isHeld: boolean) => void>();

jest.mock('react-native-gesture-handler', () => {
  const Through = ({ children }: { children: ReactNode }) => children;
  const same = (config: object) => config;
  return {
    GestureHandlerRootView: Through,
    GestureDetector: ({ gesture, children }: { gesture: Gestures; children: ReactNode }) => {
      mockGestures = gesture;
      return children;
    },
    usePinchGesture: same,
    usePanGesture: same,
    useTapGesture: same,
    useSimultaneousGestures: (pinch: object, drag: object, doubleTap: object) => ({ pinch, drag, doubleTap }),
  };
});
jest.mock('react-native-reanimated', () => {
  const { useState } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (first: unknown) =>
      useState(() => {
        let value = first;
        return {
          get: () => value,
          set: (next: unknown) => {
            value = next;
          },
        };
      })[0],
    useAnimatedStyle: (make: typeof mockStyle) => {
      mockStyle = make;
      return {};
    },
    withTiming: (to: unknown) => to,
  };
});
jest.mock('react-native-worklets', () => ({ scheduleOnRN: (run: (value: unknown) => void, value: unknown) => run(value) }));
jest.mock('@/components/project/SwipeTabs', () => ({ useSwipeHold: (isHeld: boolean) => mockHold(isHeld) }));

const shown = () => Object.assign({}, ...mockStyle().transform) as { translateX: number; translateY: number; scale: number };

/** A box of 400 by 800 points with a square picture in it: 400 by 400 at scale 1. */
async function open() {
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<ImagePreview uri="data:image/png;base64,QUJD" />);
  });
  const box = renderer.container.queryAll((node) => typeof node.props.onLayout === 'function')[0]!;
  const picture = renderer.container.queryAll((node) => typeof node.props.onLoad === 'function')[0]!;
  await act(async () => {
    (box.props.onLayout as (event: object) => void)({ nativeEvent: { layout: { width: 400, height: 800 } } });
    (picture.props.onLoad as (event: object) => void)({ nativeEvent: { source: { width: 1000, height: 1000 } } });
  });
}

const tap = (x: number, y: number) => act(async () => mockGestures.doubleTap.onActivate({ x, y }));

/** A pinch at the middle of the box, spread to `by` times as far apart. */
const pinch = (by: number, numberOfPointers = 2) =>
  act(async () => {
    const fingers = { numberOfPointers, focalX: 200, focalY: 400 };
    mockGestures.pinch.onActivate(fingers);
    mockGestures.pinch.onUpdate({ ...fingers, scaleChange: by });
    mockGestures.pinch.onDeactivate();
  });

beforeEach(() => {
  mockHold.mockClear();
});

describe('the picture of a file', () => {
  it('zooms with two fingers, and holds the tabs and takes one finger only while zoomed', async () => {
    await open();
    expect(mockGestures.drag.enabled).toBe(false);
    await pinch(3);
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 3 });
    expect(mockGestures.drag.enabled).toBe(true);
    expect(mockHold).toHaveBeenLastCalledWith(true);
    await pinch(0.1);
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 1 });
    expect(mockGestures.drag.enabled).toBe(false);
    expect(mockHold).toHaveBeenLastCalledWith(false);
  });

  it('zooms with the pinch of a trackpad, which counts no finger, and is scrolled by it', async () => {
    await open();
    await pinch(2, 0);
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 2 });
    expect(mockGestures.drag.enableTrackpadTwoFingerGesture).toBe(true);
  });

  it('is dragged by one finger, never out of sight', async () => {
    await open();
    await pinch(3);
    await act(async () => mockGestures.drag.onUpdate({ numberOfPointers: 1, changeX: 30, changeY: -20 }));
    expect(shown()).toEqual({ translateX: 30, translateY: -20, scale: 3 });
    await act(async () => mockGestures.drag.onUpdate({ numberOfPointers: 1, changeX: 5000, changeY: -5000 }));
    expect(shown()).toEqual({ translateX: 400, translateY: -200, scale: 3 });
    // Two fingers are the pinch's.
    await act(async () => mockGestures.drag.onUpdate({ numberOfPointers: 2, changeX: -50, changeY: 50 }));
    expect(shown()).toEqual({ translateX: 400, translateY: -200, scale: 3 });
  });

  it('does not jump when a finger of the pinch lifts or comes back', async () => {
    await open();
    await pinch(3);
    const two = { numberOfPointers: 2, focalX: 200, focalY: 400 };
    await act(async () => mockGestures.pinch.onActivate(two));
    await act(async () => mockGestures.pinch.onUpdate({ numberOfPointers: 1, focalX: 380, focalY: 400, scaleChange: 1 }));
    await act(async () => mockGestures.pinch.onUpdate({ ...two, scaleChange: 1 }));
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 3 });
    // The two move together: the picture goes with them.
    await act(async () => mockGestures.pinch.onUpdate({ ...two, focalX: 240, scaleChange: 1 }));
    expect(shown()).toEqual({ translateX: 40, translateY: 0, scale: 3 });
  });

  it('goes on with the one finger left of a pinch begun on the whole picture', async () => {
    await open();
    const two = { numberOfPointers: 2, focalX: 200, focalY: 400 };
    const one = { numberOfPointers: 1, focalX: 300, focalY: 400, scaleChange: 1 };
    await act(async () => mockGestures.pinch.onActivate(two));
    await act(async () => mockGestures.pinch.onUpdate({ ...two, scaleChange: 3 }));
    // The other finger lifts: no jump to the one that stays.
    await act(async () => mockGestures.pinch.onUpdate(one));
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 3 });
    await act(async () => mockGestures.pinch.onUpdate({ ...one, focalX: 340, focalY: 420 }));
    expect(shown()).toEqual({ translateX: 40, translateY: 20, scale: 3 });
  });

  it('leaves that finger to the drag where the drag is on', async () => {
    await open();
    await pinch(3);
    const one = { numberOfPointers: 1, focalX: 300, focalY: 400, scaleChange: 1 };
    await act(async () => mockGestures.pinch.onActivate({ numberOfPointers: 2, focalX: 200, focalY: 400 }));
    await act(async () => mockGestures.pinch.onUpdate(one));
    await act(async () => mockGestures.pinch.onUpdate({ ...one, focalX: 340 }));
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 3 });
  });

  it('goes in where tapped twice, and back', async () => {
    await open();
    expect(mockGestures.doubleTap.numberOfTaps).toBe(2);
    await tap(300, 450);
    expect(shown()).toEqual({ translateX: -150, translateY: -75, scale: 2.5 });
    expect(mockGestures.drag.enabled).toBe(true);
    await tap(10, 10);
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 1 });
    expect(mockGestures.drag.enabled).toBe(false);
  });
});
