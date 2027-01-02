// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import type { ChatRow } from '@axiboard/shared/chat/chat-groups';
import { PromptArrows } from '../PromptArrows';

// The list of the prompts of a conversation, beside the arrows that go from one to another.

let mockOn: boolean | undefined;
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({ data: { values: { promptNavigation: mockOn } } }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => ({ useKeyboardState: () => 0 }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const NOW = Date.parse('2026-03-01T12:00:00Z');
const row = (id: string, kind: 'user' | 'assistant', text: string, time?: string) => ({ kind: 'item', id, item: { id, kind, text, time } }) as unknown as ChatRow;
// Newest first, as the list has them.
const ROWS = [row('a2', 'assistant', 'Done'), row('u2', 'user', 'then the\n docs'), { kind: 'time', id: 'time:u2', label: '10:00' } as ChatRow, row('a1', 'assistant', 'Done'), row('u1', 'user', 'Fix the cart', '2026-03-01T10:00:00Z')];

const scrollToIndex = jest.fn();
const onLoadEarlier = jest.fn();
let renderer: ReturnType<typeof createRoot>;

async function show(rows: readonly ChatRow[], earlier: Partial<Parameters<typeof PromptArrows>[0]> = {}) {
  const list = { current: { scrollToIndex } } as unknown as Parameters<typeof PromptArrows>[0]['list'];
  await act(async () => renderer.render(<PromptArrows list={list} rows={rows} shown={{ current: new Set(['a2']) }} now={NOW} earlier={0} loadingEarlier={false} {...earlier} />));
}

beforeEach(() => {
  mockOn = true;
  scrollToIndex.mockClear();
  onLoadEarlier.mockClear();
  renderer = createRoot();
});
afterEach(() => act(async () => renderer.unmount()));

describe('Prompts', () => {
  it('lists the requests in reading order, and goes to the one that is tapped', async () => {
    await show(ROWS);
    expect(await pressLabel(renderer, 'Prompts')).toBe(true);
    const words = textsOf(renderer);
    expect(words.indexOf('Fix the cart')).toBeLessThan(words.indexOf('then the docs'));
    expect(words.join('\n')).not.toMatch(/not complete|Done/);
    expect(await pressText(renderer, 'Fix the cart')).toBe(true);
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 4, viewPosition: 1, animated: true });
    expect(textsOf(renderer)).not.toContain('Fix the cart');
    // The arrows go on from there.
    await pressLabel(renderer, 'Next prompt');
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    await pressLabel(renderer, 'Previous prompt');
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 1, viewPosition: 1, animated: true });
  });

  it('says that older ones may be missing, and loads them', async () => {
    await show(ROWS, { earlier: 250, onLoadEarlier });
    await pressLabel(renderer, 'Prompts');
    expect(textsOf(renderer)).toContain('This list is not complete: older prompts may be in messages not loaded yet.');
    expect(await pressText(renderer, 'Load 100 earlier messages')).toBe(true);
    expect(onLoadEarlier).toHaveBeenCalledWith(100);
    await show(ROWS, { earlier: 250, loadingEarlier: true, onLoadEarlier });
    expect(textsOf(renderer)).toContain('Loading earlier messages…');
    expect(textsOf(renderer)).not.toContain('Load 10 earlier messages');
  });

  it('opens with nothing loaded yet, and offers the one choice there is', async () => {
    await show([], { earlier: 1, onLoadEarlier });
    await pressLabel(renderer, 'Prompts');
    expect(textsOf(renderer)).toContain('No prompts in the messages loaded.');
    expect(await pressText(renderer, 'Load 1 earlier message')).toBe(true);
    await show([], { earlier: 1 });
    expect(textsOf(renderer)).not.toContain('Load 1 earlier message');
  });

  it('is not there without messages, nor with the prompt navigation off', async () => {
    await show([]);
    expect(await pressLabel(renderer, 'Prompts')).toBe(false);
    mockOn = false;
    await show(ROWS);
    expect(await pressLabel(renderer, 'Prompts')).toBe(false);
  });
});
