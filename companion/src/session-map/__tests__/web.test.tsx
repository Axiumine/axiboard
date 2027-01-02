// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** @jest-environment node */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

import { hook, unmountAll } from '@/agents/testing/desktop';
import { usePng } from '../png.web';
import { useWheel } from '../wheel.web';

// What a computer does its own way: the wheel over the map, and a picture of it.

const scope = globalThis as unknown as { window: any; document: any };

afterEach(unmountAll);

describe('the wheel', () => {
  it('moves the map, and with Ctrl or Cmd brings it closer', async () => {
    let turn: (event: unknown) => void = () => {};
    const element = {
      addEventListener: jest.fn((_name: string, listener: typeof turn) => {
        turn = listener;
      }),
      removeEventListener: jest.fn(),
      getBoundingClientRect: () => ({ left: 10, top: 20 }),
    };
    const wheel = { pan: jest.fn(), zoom: jest.fn() };
    await hook(() => useWheel({ current: element }, wheel));
    const event = { preventDefault: jest.fn(), deltaX: 1, deltaY: 220, clientX: 15, clientY: 30, ctrlKey: false, metaKey: false };
    turn(event);
    turn({ ...event, ctrlKey: true });
    turn({ ...event, metaKey: true });
    expect(wheel.pan).toHaveBeenCalledWith(-1, -220);
    expect(wheel.zoom).toHaveBeenCalledWith(Math.exp(-1), { x: 5, y: 10 });
    expect(event.preventDefault).toHaveBeenCalledTimes(3);
    await unmountAll();
    expect(element.removeEventListener).toHaveBeenCalled();
  });

  it('waits for nothing when there is no element', async () => {
    await expect(hook(() => useWheel({ current: null }, { pan: () => {}, zoom: () => {} }))).resolves.toBeDefined();
  });
});

describe('a picture', () => {
  const picture = (context: unknown) => {
    const canvas = { width: 0, height: 0, getContext: () => context, toDataURL: () => 'data:image/png;base64,QUJD' };
    scope.window = Object.assign(scope.window ?? {}, {
      Image: class {
        src = '';
        decode = async () => {};
      },
    });
    scope.document = { createElement: () => canvas };
    return canvas;
  };

  it('is drawn on a canvas, twice as large at most', async () => {
    const drawImage = jest.fn();
    const canvas = picture({ drawImage });
    const { current } = await hook(usePng);
    await expect(current.png('<svg/>', { width: 100, height: 50 })).resolves.toBe('QUJD');
    expect([canvas.width, canvas.height, current.element]).toEqual([200, 100, null]);
    await current.png('<svg/>', { width: 16384, height: 10 });
    expect(canvas.width).toBe(8192);
  });

  it('says when there is no canvas to draw on', async () => {
    picture(null);
    const { current } = await hook(usePng);
    await expect(current.png('<svg/>', { width: 1, height: 1 })).rejects.toThrow('could not be drawn');
  });
});
