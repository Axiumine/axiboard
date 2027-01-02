// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's context bar and the values it reads (state/session-context.ts): nothing while unknown, only the number without
// the size of the window, and each bar keeps to its own session through a re-key,
// one drawn once included.
import { act, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import type { ContextUsage } from '../../../shared/src/remote/dto';
import { contextTokensOf, rekeySessionContext, seedSessionContext, setSessionContext } from '../state/session-context';
import { ContextMeter } from './ContextMeter';

const IDS = ['a', 'b', 'c', 'd'];
const say = (id: string, context: ContextUsage | null) => act(() => setSessionContext(id, context));
const rekey = (from: string, to: string) => act(() => rekeySessionContext(from, to));
const unknownWindow = (tokens: number): ContextUsage => ({ tokens, window: null });

afterEach(() => {
  for (const id of IDS) setSessionContext(id, null);
});

test('the tokens alone are known as long as the value is', () => {
  say('a', unknownWindow(142_000));
  expect([contextTokensOf('a'), contextTokensOf('b')]).toEqual([142_000, null]);
});

describe('the context bar of a session', () => {
  test('is not there while the value is not known, and goes when the value goes', () => {
    const { container } = render(<ContextMeter sessionId="a" />);
    expect(container.innerHTML).toBe('');
    say('a', unknownWindow(142_000));
    expect(screen.getByRole('img', { name: 'Context: 142k tokens' })).toHaveAttribute('title', 'Context: 142k tokens');
    say('a', null);
    expect(container.innerHTML).toBe('');
  });

  test('without the size of the window shows the number only: no bar and no colour', () => {
    const { container } = render(<ContextMeter sessionId="a" />);
    say('a', unknownWindow(142_000));
    expect(container.firstElementChild?.className).toBe('context-meter');
    expect(container.querySelector('.context-meter-track')).toBeNull();
    expect(container.textContent).toBe('142k ctx');
  });

  test('with the size of the window fills the bar in proportion and warns near the end', () => {
    const { container } = render(<ContextMeter sessionId="a" className="chat-context" />);
    const meter = () => container.firstElementChild;
    const fill = () => container.querySelector<HTMLElement>('.context-meter-fill')?.style.width;
    say('a', { tokens: 142_000, window: 258_000 });
    expect(meter()?.className).toBe('context-meter is-ok chat-context');
    expect(fill()).toBe('55%');
    expect(screen.getByRole('img', { name: 'Context: 142k of 258k tokens (55%)' })).toBe(meter());
    say('a', { tokens: 200_000, window: 258_000 });
    expect(meter()?.className).toContain('is-warn');
    say('a', { tokens: 250_000, window: 258_000 });
    expect(meter()?.className).toContain('is-full');
    expect(fill()).toBe('97%');
  });

  test('a new value draws only the bar of its session', () => {
    let drawn = 0;
    render(
      <>
        <ContextMeter sessionId="a" />
        <Profiler
          id="b"
          onRender={() => {
            drawn += 1;
          }}
        >
          <ContextMeter sessionId="b" />
        </Profiler>
      </>,
    );
    say('b', unknownWindow(1000));
    const before = drawn;
    say('a', unknownWindow(2000));
    say('a', unknownWindow(3000));
    expect(drawn).toBe(before);
  });

  test('a snapshot does not replace what an event already said', () => {
    const { container } = render(<ContextMeter sessionId="a" />);
    act(() => seedSessionContext('a', unknownWindow(1000)));
    expect(container.textContent).toBe('1k ctx');
    say('a', unknownWindow(2000));
    act(() => seedSessionContext('a', unknownWindow(1000)));
    expect(container.textContent).toBe('2k ctx');
  });

  test('a re-keyed session takes its value with it; a bar drawn once reads the id its session has then', () => {
    let id = 'a';
    const row = render(<ContextMeter sessionId="a" />).container;
    const card = render(<ContextMeter sessionId={() => id} />).container;
    say('a', unknownWindow(1000));
    act(() => {
      rekeySessionContext('a', 'b');
      id = 'b';
    });
    expect([row.textContent, card.textContent]).toEqual(['', '1k ctx']);
    say('b', unknownWindow(2000));
    expect(card.textContent).toBe('2k ctx');
    // The id a fork left, resumed: a session of its own again, and the fork's bar keeps to the fork.
    say('a', unknownWindow(5000));
    expect([row.textContent, card.textContent]).toEqual(['5k ctx', '2k ctx']);
  });

  test('a re-key of a session without a value leaves the new id as it was', () => {
    const { container } = render(<ContextMeter sessionId="d" />);
    say('d', unknownWindow(4000));
    rekey('c', 'd');
    expect(container.textContent).toBe('4k ctx');
  });
});
