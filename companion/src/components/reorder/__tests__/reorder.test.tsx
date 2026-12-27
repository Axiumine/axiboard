// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act, useState } from 'react';
import { Animated, PanResponder, View, type PanResponderCallbacks, type ViewProps } from 'react-native';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { hearBack } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import { ReorderHandle, ReorderItem, ReorderProvider } from '../Reorder';

const IDS = ['a', 'b', 'c'];
const HEIGHT = 50;

type Grip = Record<'onPanResponderGrant' | 'onPanResponderMove' | 'onPanResponderRelease', (event: unknown, gesture: { dy: number }) => void>;

let grips: Grip[];
let rows: number;
let back: ReturnType<typeof hearBack>;
const onOrder = jest.fn<(group: string, ids: string[], moved: string) => void>();
const onDragChange = jest.fn<(isDragging: boolean) => void>();

/** The rows are on screen one under the other. */
function PlacedView({ ref, ...props }: ViewProps & { ref?: (view: unknown) => void }) {
  const [at] = useState(() => rows++);
  return (
    <View
      {...props}
      ref={() => {
        ref?.({ measureInWindow: (done: (...frame: number[]) => void) => done(0, at * HEIGHT, 300, HEIGHT) });
      }}
    />
  );
}

const pull = (what: keyof Grip, dy = 0) =>
  act(async () => {
    grips[0]?.[what]({}, { dy });
  });

beforeEach(async () => {
  jest.clearAllMocks();
  grips = [];
  back = hearBack();
  jest.spyOn(PanResponder, 'create').mockImplementation((config: PanResponderCallbacks) => {
    grips.push(config as unknown as Grip);
    return { panHandlers: {}, getInteractionHandle: () => undefined } as unknown as ReturnType<typeof PanResponder.create>;
  });
  rows = 0;
  Object.defineProperty(Animated, 'View', { configurable: true, value: PlacedView });
  await newScreen().draw(
    <ReorderProvider onOrder={onOrder} onDragChange={onDragChange}>
      {IDS.map((id) => (
        <ReorderItem key={id} group="g" id={id} ids={IDS} rowKey={id}>
          <ReorderHandle label={id} />
        </ReorderItem>
      ))}
    </ReorderProvider>,
  );
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('puts a row where it is let go', async () => {
  await pull('onPanResponderGrant');
  await pull('onPanResponderMove', 3 * HEIGHT);
  await pull('onPanResponderRelease');
  expect(onOrder.mock.calls).toEqual([['g', ['b', 'c', 'a'], 'a']]);
  expect(onDragChange.mock.calls).toEqual([[true], [false]]);
  expect(back.count()).toBe(0);
});

it('puts a row that is held back in its place with Back, or Escape, whatever the finger does after', async () => {
  expect(back.count()).toBe(0);
  await pull('onPanResponderGrant');
  await pull('onPanResponderMove', 3 * HEIGHT);
  await act(async () => {
    expect(back.press()).toBe(true);
  });
  expect(onDragChange).toHaveBeenLastCalledWith(false);
  // From here on Back is of the screen again.
  expect(back.count()).toBe(0);
  await pull('onPanResponderMove', HEIGHT);
  await pull('onPanResponderRelease');
  expect(onOrder).not.toHaveBeenCalled();
});
