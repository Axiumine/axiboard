// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, Text } from 'react-native';

import { show, unmountAll } from '@/agents/testing/desktop';
import { AsideForKeyboard } from '@/components/AsideForKeyboard';

let mockTyping = false;
let mockHeight = 800;
jest.mock('react-native-keyboard-controller', () => ({ ...jest.requireActual<object>('react-native-keyboard-controller/jest'), useKeyboardState: (pick: (state: { isVisible: boolean }) => unknown) => pick({ isVisible: mockTyping }) }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<object>('@/layout/size'), useWindowHeight: () => mockHeight }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));

type Screen = Awaited<ReturnType<typeof show>>;
const hidden = (screen: Screen) => screen.container.queryAll((node) => StyleSheet.flatten(node.props.style as never)?.['display' as never] === 'none').length > 0;
const room = (screen: Screen) => screen.container.queryAll((node) => node.props.testID === 'status-bar-room').map((node) => StyleSheet.flatten(node.props.style as never)?.['height' as never]);

const bars = (top: boolean) => (
  <AsideForKeyboard top={top}>
    <Text>The title</Text>
  </AsideForKeyboard>
);

describe('the bars over a field', () => {
  beforeEach(() => {
    mockTyping = false;
    mockHeight = 800;
  });
  afterEach(unmountAll);

  it('stay on a phone held upright, typed in or not', async () => {
    const screen = await show(bars(true));
    expect([hidden(screen), room(screen)]).toEqual([false, []]);
    mockTyping = true;
    await screen.again(bars(true));
    expect([hidden(screen), room(screen)]).toEqual([false, []]);
  });

  it('go on a phone held on its side while the field is typed in, and come back', async () => {
    mockHeight = 385;
    const screen = await show(bars(true));
    expect([hidden(screen), room(screen)]).toEqual([false, []]);
    mockTyping = true;
    await screen.again(bars(true));
    expect([hidden(screen), room(screen)]).toEqual([true, [24]]);
    mockTyping = false;
    await screen.again(bars(true));
    expect([hidden(screen), room(screen)]).toEqual([false, []]);
  });

  it('leave no room of their own where others are over them', async () => {
    mockHeight = 385;
    mockTyping = true;
    const screen = await show(bars(false));
    expect([hidden(screen), room(screen)]).toEqual([true, []]);
  });
});
