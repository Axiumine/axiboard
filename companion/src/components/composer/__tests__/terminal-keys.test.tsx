// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel } from '@/activity/testing/press';
import { spoken, type Modifiers } from '@/terminal/keys';
import { TerminalKeys } from '../TerminalKeys';

// The rows of the key bar: both upright, one at a time in a low window, so that the terminal keeps some room.

let mockHeight = 915;

jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useWindowHeight: () => mockHeight }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('expo-clipboard', () => ({}));

const mounted: ReturnType<typeof createRoot>[] = [];

async function show(height: number, held: Modifiers = {}) {
  mockHeight = height;
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => renderer.render(<TerminalKeys sessionId="s1" send={() => {}} held={held} onHeldChange={() => {}} />));
  return renderer;
}

const find = (renderer: ReturnType<typeof createRoot>, label: string) => renderer.container.queryAll((node) => node.props.accessibilityLabel === label)[0];
const has = (renderer: ReturnType<typeof createRoot>, action: string) => find(renderer, spoken(action)) !== undefined;

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
});

describe('the rows of the key bar', () => {
  it('are both there on a phone held upright', async () => {
    const renderer = await show(915);
    expect([has(renderer, 'Esc'), has(renderer, 'Tab')]).toEqual([true, true]);
    expect(find(renderer, 'Other keys')).toBeUndefined();
  });

  it('take turns on a phone on its side', async () => {
    const renderer = await show(385);
    expect([has(renderer, 'Esc'), has(renderer, 'Tab')]).toEqual([true, false]);
    expect(await pressLabel(renderer, 'Other keys')).toBe(true);
    expect([has(renderer, 'Esc'), has(renderer, 'Tab')]).toEqual([false, true]);
    await pressLabel(renderer, 'Other keys');
    expect([has(renderer, 'Esc'), has(renderer, 'Tab')]).toEqual([true, false]);
  });

  it('make a long word smaller rather than cut it, as with larger text', async () => {
    const renderer = await show(915);
    const words = renderer.container.queryAll((node) => node.type === 'Text' && ['PASTE', 'COPY'].includes(node.children.join('')));
    expect(words.map((word) => [word.props.numberOfLines, word.props.adjustsFontSizeToFit])).toEqual([
      [1, true],
      [1, true],
    ]);
  });

  it('say when a lit modifier waits in the other row', async () => {
    const renderer = await show(385, { ctrl: true });
    expect(find(renderer, 'Other keys')?.props.accessibilityState).toEqual({ selected: true });
    await pressLabel(renderer, 'Other keys');
    expect(find(renderer, 'Other keys')?.props.accessibilityState).toEqual({ selected: false });
  });
});
