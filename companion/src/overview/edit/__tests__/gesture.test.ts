// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, it, jest } from '@jest/globals';
import type { LegacyPanGesture } from 'react-native-gesture-handler';

import { GridDrag, widgetGesture } from '../drag';

const mockBlocks = jest.fn<(gesture: unknown) => void>();

jest.mock('@/shell/words', () => ({ ON_COMPUTER: true }));
jest.mock('react-native-gesture-handler', () => {
  const gesture = (): object => {
    const one: object = new Proxy(
      {},
      {
        get: (_target, name) => (value: unknown) => {
          if (name === 'blocksExternalGesture') mockBlocks(value);
          return one;
        },
      },
    );
    return one;
  };
  return { Gesture: { Pan: gesture, Tap: gesture, Race: gesture }, PointerType: {} };
});

it('takes a mouse before the swipe between the tabs does, where there is one', () => {
  widgetGesture('plan', new GridDrag(), () => {});
  expect(mockBlocks).not.toHaveBeenCalled();
  const swipe = {} as LegacyPanGesture;
  widgetGesture('plan', new GridDrag(swipe), () => {});
  expect(mockBlocks.mock.calls).toEqual([[swipe]]);
});
