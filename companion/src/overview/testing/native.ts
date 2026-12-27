// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { jest } from '@jest/globals';

// What a screen of the Overview is drawn over and a test does not have: the connection to a computer, the router and the
// native modules. A test of a screen imports this before anything else.

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), setParams: jest.fn() },
  useIsFocused: () => true,
  usePreventRemove: jest.fn(),
}));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-webview', () => ({ WebView: () => null }));
// Their own mocks start the native part.
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => true }));
// Each gesture keeps what it does by name, on a node of its own over what it is for.
jest.mock('react-native-gesture-handler', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const made = (kind: string, of: unknown[] = []) => {
    const does: Record<string, unknown> = {};
    const gesture: object = new Proxy(
      { kind, of, does },
      {
        get: (target, name) =>
          name in target
            ? Reflect.get(target, name)
            : (value: unknown) => {
                does[String(name)] = value;
                return gesture;
              },
      },
    );
    return gesture;
  };
  return {
    GestureDetector: ({ gesture, children }: { gesture: unknown; children: ReactNode }) => createElement('GestureDetector', { gesture }, children),
    Gesture: { Tap: () => made('tap'), Pan: () => made('pan'), Race: (...of: unknown[]) => made('race', of) },
    PointerType: { TOUCH: 0, STYLUS: 1, MOUSE: 2 },
  };
});
jest.mock('@/components/chat/ImageViewer', () => ({ ImageViewer: () => null, openImageViewer: () => {} }));
jest.mock('@/components/project/SwipeTabs', () => ({ useSwipeHold: () => {}, useSwipeTabsGesture: () => null }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
// The device of a test has its text twice as big.
jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useTextScale: () => 1 }));
