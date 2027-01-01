// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactNode } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, type ViewStyle } from 'react-native';
import { createRoot } from 'test-renderer';

import { fixed } from '@/theme';
import { ImageViewer, openImages } from '../ImageViewer';

type Event = Record<string, number>;
type Gestures = {
  pinch: { onActivate: (event: Event) => void; onUpdate: (event: Event) => void; onDeactivate: () => void };
  drag: { enabled: boolean; onUpdate: (event: Event) => void };
  doubleTap: { onActivate: (event: Event) => void };
};
let mockGestures: Gestures;
let mockStyle: () => { transform: object[] };
let mockOnComputer = false;
let mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };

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
jest.mock('@/components/project/SwipeTabs', () => ({ useSwipeHold: () => {} }));
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => mockInsets }));
jest.mock('expo-image', () => ({ Image: jest.requireActual<typeof import('react-native')>('react-native').View }));
jest.mock('expo-file-system', () => ({}));
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => false }));
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');

const images = ['QQ==', 'Qg=='].map((data) => ({ uri: `data:image/png;base64,${data}`, mediaType: 'image/png' }));
let renderer: ReturnType<typeof createRoot>;

const shown = () => Object.assign({}, ...mockStyle().transform) as { translateX: number; translateY: number; scale: number };

/** A screen of 400 by 800 points with a square picture on it: 376 by 376 inside its margin. */
async function measure() {
  const box = renderer.container.queryAll((node) => node.props.collapsable === false && typeof node.props.onLayout === 'function')[0]!;
  const picture = renderer.container.queryAll((node) => typeof node.props.onLoad === 'function')[0]!;
  await act(async () => {
    (box.props.onLayout as (event: object) => void)({ nativeEvent: { layout: { width: 400, height: 800 } } });
    (picture.props.onLoad as (event: object) => void)({ source: { width: 1000, height: 1000 } });
  });
}

async function open() {
  renderer = createRoot();
  await act(async () => {
    openImages(images);
    renderer.render(<ImageViewer />);
  });
  await measure();
}

/** A pinch with its middle at `x`, `y`, spread to `by` times as far apart. */
const pinch = (x: number, y: number, by: number) =>
  act(async () => {
    const fingers = { numberOfPointers: 2, focalX: x, focalY: y };
    mockGestures.pinch.onActivate(fingers);
    mockGestures.pinch.onUpdate({ ...fingers, scaleChange: by });
    mockGestures.pinch.onDeactivate();
  });

afterEach(async () => {
  mockOnComputer = false;
  mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
  await act(async () => renderer.unmount());
});

describe("the chat's image viewer", () => {
  it('zooms around the fingers, and is never dragged out of sight', async () => {
    await open();
    await pinch(300, 450, 3);
    expect(shown()).toEqual({ translateX: -200, translateY: -100, scale: 3 });
    await act(async () => mockGestures.drag.onUpdate({ numberOfPointers: 1, changeX: 5000, changeY: -5000 }));
    expect(shown()).toEqual({ translateX: 364, translateY: -164, scale: 3 });
  });

  it('goes in where tapped twice, and back', async () => {
    await open();
    await act(async () => mockGestures.doubleTap.onActivate({ x: 300, y: 450 }));
    expect(shown()).toEqual({ translateX: -150, translateY: -70, scale: 2.5 });
    await act(async () => mockGestures.doubleTap.onActivate({ x: 10, y: 10 }));
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 1 });
  });

  it("keeps a zoomed picture between the system's bars, and what is over it on a dark ground", async () => {
    mockInsets = { top: 48, right: 0, bottom: 48, left: 0 };
    await open();
    const styleOf = (node: { props: Record<string, unknown> }) => (StyleSheet.flatten(node.props.style as ViewStyle) ?? {}) as ViewStyle;
    const styled = (test: (style: ViewStyle) => boolean) => renderer.container.queryAll((node) => test(styleOf(node)));
    expect(styled((style) => style.position === 'absolute' && style.top === 48 && style.bottom === 48)).toHaveLength(1);
    const close = renderer.container.queryAll((node) => node.props.accessibilityLabel === 'Close')[0]!;
    expect(styleOf(close).backgroundColor).toBe(fixed.scrim);
    const words = renderer.container.queryAll((node) => node.type === 'Text');
    expect(words.map((word) => styleOf(word).backgroundColor)).toEqual([fixed.scrim, fixed.scrim]);
  });

  it('is no picture the browser drags by itself, as the mouse moves it once zoomed', async () => {
    await open();
    const picture = renderer.container.queryAll((node) => typeof node.props.onLoad === 'function')[0]!;
    expect(picture.props.draggable).toBe(false);
  });

  it('starts another picture unzoomed', async () => {
    await open();
    await pinch(300, 450, 3);
    await act(async () => openImages(images, 1));
    await measure();
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 1 });
    expect(mockGestures.drag.enabled).toBe(false);
  });

  it('on a computer takes the drag from the start, as the pinch of the web ends with a finger', async () => {
    mockOnComputer = true;
    await open();
    expect(mockGestures.drag.enabled).toBe(true);
    await act(async () => mockGestures.drag.onUpdate({ numberOfPointers: 1, changeX: 30, changeY: 30 }));
    expect(shown()).toEqual({ translateX: 0, translateY: 0, scale: 1 });
  });
});
