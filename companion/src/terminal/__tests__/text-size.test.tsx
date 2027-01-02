// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Text } from 'react-native';
import { createRoot } from 'test-renderer';

import { MAX_FONT_SIZE } from '../defaults';
import { useTextSize } from '../fit-turn';

const mockRun = jest.fn<(js: string) => void>();
let step: (delta: number) => void;

function Probe({ id, card = false }: { id: string; card?: boolean }) {
  const [size, change] = useTextSize(id, mockRun, card);
  useEffect(() => {
    step = change;
  }, [change]);
  return <Text>{size}</Text>;
}

async function show(id: string, card?: boolean) {
  const root = createRoot();
  await act(async () => root.render(<Probe id={id} card={card} />));
  const size = () => Number(root.container.queryAll((node) => node.type === 'Text')[0]!.children.join(''));
  return { size, close: () => act(async () => root.unmount()) };
}

const pass = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  mockRun.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the size of a terminal’s text', () => {
  it('is the one of the view before, across a turn, and goes to the page', async () => {
    const first = await show('a');
    await act(async () => step(1));
    await act(async () => step(1));
    await first.close();
    mockRun.mockClear();
    const next = await show('a');
    expect(next.size()).toBe(14);
    expect(mockRun.mock.calls).toEqual([['ax.fontSize(14)']]);
    await next.close();
  });

  it('is the usual one again once the session was left', async () => {
    const first = await show('b');
    await act(async () => step(1));
    await first.close();
    await pass(1000);
    mockRun.mockClear();
    const next = await show('b');
    expect(next.size()).toBe(12);
    expect(mockRun).not.toHaveBeenCalled();
    await next.close();
  });

  it('is not the one of another session, nor of a card, and stays within its limits', async () => {
    const first = await show('c');
    await act(async () => step(100));
    expect(first.size()).toBe(MAX_FONT_SIZE);
    const other = await show('d');
    expect(other.size()).toBe(12);
    const card = await show('c', true);
    expect(card.size()).toBe(12);
    for (const view of [first, other, card]) await view.close();
  });
});
