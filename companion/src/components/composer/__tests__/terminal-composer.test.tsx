// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel } from '@/activity/testing/press';
import { TerminalComposer } from '../TerminalComposer';

// The key bar of the terminal in a low window, a phone on its side: behind a button, so that the terminal has room.

let mockHeight = 914;
let mockHeld: { ctrl?: unknown } = {};
let mockHold: (held: object) => void;

jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useWindowHeight: () => mockHeight }));
jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => 'Test Mac' }));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => false }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../AttachmentStrip', () => ({ AttachmentStrip: () => null }));
jest.mock('../CommandSuggestions', () => ({ CommandSuggestions: () => null }));
jest.mock('../CommandsButton', () => ({ useCommandsPanel: () => ({ dock: null, button: null }) }));
jest.mock('../ComposerField', () => ({ ComposerField: () => null }));
jest.mock('../ImproveButton', () => ({ useImproveButton: () => null }));
jest.mock('../SendButton', () => ({ SendButton: () => null }));
jest.mock('../useAttachments', () => ({ useAttachments: () => ({ paths: [], items: [] }) }));
jest.mock('../TerminalKeys', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    TerminalKeys: ({ held, onHeldChange }: { held: object; onHeldChange: (held: object) => void }) => {
      mockHeld = held;
      mockHold = onHeldChange;
      return <View testID="keys" />;
    },
  };
});

const mounted: ReturnType<typeof createRoot>[] = [];

async function show(height: number) {
  mockHeight = height;
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => renderer.render(<TerminalComposer sessionId="s1" send={() => {}} />));
  return renderer;
}

const keys = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => node.props.testID === 'keys').length;
const button = (renderer: ReturnType<typeof createRoot>, label: string) => renderer.container.queryAll((node) => node.props.accessibilityLabel === label)[0];

async function press(renderer: ReturnType<typeof createRoot>, label: string) {
  expect(await pressLabel(renderer, label)).toBe(true);
}

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
});

describe('the key bar of the terminal', () => {
  it('is always there on a phone held upright', async () => {
    const renderer = await show(914);
    expect(keys(renderer)).toBe(1);
    expect(button(renderer, 'Show the keys')).toBeUndefined();
  });

  it('is behind a button on a phone on its side', async () => {
    const renderer = await show(411);
    expect(keys(renderer)).toBe(0);
    await press(renderer, 'Show the keys');
    expect(keys(renderer)).toBe(1);
    await press(renderer, 'Hide the keys');
    expect(keys(renderer)).toBe(0);
  });

  it('lets go of a modifier that was lit when it is hidden', async () => {
    const renderer = await show(411);
    await press(renderer, 'Show the keys');
    await act(async () => mockHold({ ctrl: 'once' }));
    expect(mockHeld).toEqual({ ctrl: 'once' });
    await press(renderer, 'Hide the keys');
    await press(renderer, 'Show the keys');
    expect(mockHeld).toEqual({});
  });
});
