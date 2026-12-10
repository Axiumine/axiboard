// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { useEffect } from 'react';
import { afterEach, describe, expect, test } from 'vitest';
import { isMounted, mountIsland, unmountIsland } from './mount';

function Hello({ name, onMount }: { name: string; onMount?: () => () => void }) {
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

  test('mounting again re-renders the same root; unmount empties the container', async () => {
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
    await act(async () => {
      mountIsland(box, <Hello name="c" onMount={onMount} />);
    });
    expect(box.textContent).toBe('Hello c');
    await act(async () => {
      unmountIsland(box);
    });
    expect(box.innerHTML).toBe('');
    // StrictMode mounts, cleans up and mounts again in development.
    expect(log[log.length - 1]).toBe('cleanup');
    expect(log.filter((e) => e === 'mount').length).toBe(log.filter((e) => e === 'cleanup').length);
  });
});
