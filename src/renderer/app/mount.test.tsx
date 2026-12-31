// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { dropApi, setApi } from '../../../testing/apptest-window';
import { instance } from '../../../testing/must';
import { IslandBoundary } from './IslandBoundary';
import { isMounted, mountIsland, unmountIsland } from './mount';

function Hello({ name, onMount }: Readonly<{ name: string; onMount?: () => () => void }>) {
  useEffect(() => onMount?.(), [onMount]);
  return <p className="hello">Hello {name}</p>;
}

describe('mountIsland', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  test('sync: the DOM is there when the call returns, as innerHTML was for legacy callers', () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    mountIsland(box, <Hello name="a" />, { sync: true });
    expect(box.innerHTML).toBe('<p class="hello">Hello a</p>');
    expect(isMounted(box)).toBe(true);
    unmountIsland(box, { sync: true });
  });

  test('mounting again re-renders the same root; unmount empties the container', () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    const first = mountIsland(box, <Hello name="a" />, { sync: true });
    const second = mountIsland(box, <Hello name="b" />, { sync: true });
    expect(second).toBe(first);
    expect(box.textContent).toBe('Hello b');
    expect(unmountIsland(box, { sync: true })).toBe(true);
    expect(box.innerHTML).toBe('');
    expect(isMounted(box)).toBe(false);
    expect(unmountIsland(box)).toBe(false);
  });

  test('async by default; effects run and are cleaned up on unmount', async () => {
    const box = document.createElement('div');
    const log: string[] = [];
    const onMount = () => {
      log.push('mount');
      return () => log.push('cleanup');
    };
    await act(() => {
      mountIsland(box, <Hello name="c" onMount={onMount} />);
      return Promise.resolve();
    });
    expect(box.textContent).toBe('Hello c');
    await act(() => {
      unmountIsland(box);
      return Promise.resolve();
    });
    expect(box.innerHTML).toBe('');
    // StrictMode mounts, cleans up and mounts again in development.
    expect(log[log.length - 1]).toBe('cleanup');
    expect(log.filter((e) => e === 'mount')).toHaveLength(log.filter((e) => e === 'cleanup').length);
  });
});

describe('a view that throws while it draws', () => {
  const sent: unknown[] = [];
  /** Where the entry of the log says it happened. */
  const whereOf = (entry: unknown): unknown => (typeof entry === 'object' && entry !== null && 'where' in entry ? entry.where : undefined);
  const failing = { now: true };
  const Bomb = () => {
    if (failing.now) throw new Error('bad view');
    return <p className="fine">drawn</p>;
  };

  beforeEach(() => {
    sent.length = 0;
    failing.now = true;
    setApi({
      reportPageError: (entry) => {
        sent.push(entry);
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    dropApi();
    vi.restoreAllMocks();
  });

  const mountBomb = (): HTMLElement => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    mountIsland(
      box,
      <section>
        <Bomb />
      </section>,
      { sync: true },
    );
    return box;
  };

  test('the container shows a short message with a button, and the error reaches the log with the views it came through', () => {
    const box = mountBomb();
    expect(box.querySelector('[role="alert"]')?.textContent).toBe('This part of the window could not be drawn.Draw it again');
    expect(box.querySelector('section')).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ kind: 'render', message: 'bad view' });
    expect(String(whereOf(sent[0]))).toContain('Bomb');
    expect(isMounted(box)).toBe(true);
  });

  test('the button draws the same view again: it fails again while it must, and shows once it can', () => {
    const box = mountBomb();
    const button = (): HTMLButtonElement => instance(box.querySelector('button'), HTMLButtonElement);
    act(() => button().click());
    expect(box.querySelector('[role="alert"]')).not.toBeNull();
    expect(sent).toHaveLength(2);
    failing.now = false;
    act(() => button().click());
    expect(box.innerHTML).toBe('<section><p class="fine">drawn</p></section>');
  });

  test('mounting new content into the root that failed draws it normally', () => {
    const box = mountBomb();
    mountIsland(box, <Hello name="again" />, { sync: true });
    expect(box.innerHTML).toBe('<p class="hello">Hello again</p>');
    expect(sent).toHaveLength(1);
  });

  test('a stack React did not give is reported with no place', () => {
    new IslandBoundary({}).componentDidCatch(new Error('x'), { componentStack: null });
    expect(sent).toEqual([expect.objectContaining({ kind: 'render', where: '' })]);
  });
});
