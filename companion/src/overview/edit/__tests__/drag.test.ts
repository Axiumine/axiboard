// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { GAP } from '../../fit';
import { CORNER, GridDrag, type DragPort } from '../drag';

jest.mock('react-native-gesture-handler', () => ({ Gesture: {}, PointerType: {} }));

const ITEMS = [{ id: 'next-step', x: 0, y: 0, w: 4, h: 3 }, { id: 'phases', x: 4, y: 0, w: 8, h: 3 }];
const PITCH = { column: 100, row: 60 };
const AT = { x: 50, y: 20, absoluteY: 500, translationX: 0, translationY: 0 };

let port: jest.Mocked<DragPort>;
let drag: GridDrag;
let frames: (() => void)[];
let isStill: boolean;
let view: { offset: number; height: number; content: number };

const shift = () => {
  const { x, y } = drag.shift as unknown as { x: { __getValue: () => number }; y: { __getValue: () => number } };
  return [x.__getValue(), y.__getValue()];
};
/** So many frames of the screen go by. */
const pass = (count: number) => { for (let i = 0; i < count; i++) for (const frame of frames.splice(0)) frame(); };

beforeEach(() => {
  frames = [];
  isStill = false;
  view = { offset: 100, height: 800, content: 2000 };
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((frame) => { frames.push(frame as () => void); return frames.length; });
  jest.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => { frames = []; });
  port = {
    grid: jest.fn<DragPort['grid']>(() => (isStill ? null : { items: ITEMS, pitch: PITCH, view })),
    measureTop: jest.fn<DragPort['measureTop']>((done) => done(100)),
    scrollTo: jest.fn<DragPort['scrollTo']>(),
    onHeld: jest.fn<DragPort['onHeld']>(),
    onDrop: jest.fn<DragPort['onDrop']>(),
  };
  drag = new GridDrag();
  drag.connect(port);
});

afterEach(() => { jest.restoreAllMocks(); });

describe('a widget that is dragged', () => {
  it('goes where it is let go, and tells the grid only when that is another place', () => {
    drag.start('next-step', AT);
    expect(port.onHeld).toHaveBeenLastCalledWith({ id: 'next-step', how: 'move', to: { x: 0, y: 0 } });
    drag.move({ ...AT, translationX: 30, translationY: 10 });
    expect(shift()).toEqual([30, 10]);
    expect(port.onHeld).toHaveBeenCalledTimes(1);
    drag.move({ ...AT, translationX: 170, translationY: 70 });
    drag.move({ ...AT, translationX: 180, translationY: 70 });
    expect(port.onHeld).toHaveBeenCalledTimes(2);
    expect(port.onHeld).toHaveBeenLastCalledWith({ id: 'next-step', how: 'move', to: { x: 2, y: 1 } });
    expect(drag.end(true)).toBe(true);
    expect(port.onHeld).toHaveBeenLastCalledWith(null);
    expect(port.onDrop.mock.calls).toEqual([['next-step', { x: 2, y: 1 }]]);
  });

  it('is resized when it is held by its corner, where the finger first was', () => {
    const corner = { x: 4 * PITCH.column - GAP - CORNER + 1, y: 3 * PITCH.row - GAP - CORNER + 1 };
    drag.start('next-step', { ...AT, ...corner, x: corner.x + 60, translationX: 60 });
    expect(port.onHeld).toHaveBeenLastCalledWith({ id: 'next-step', how: 'size', to: { w: 4, h: 3 } });
    drag.move({ ...AT, ...corner, translationX: 210, translationY: -60 });
    drag.end(true);
    expect(port.onDrop.mock.calls).toEqual([['next-step', { w: 6, h: 2 }]]);
    drag.start('next-step', { ...AT, x: corner.x - 2, y: corner.y });
    expect(port.onHeld).toHaveBeenLastCalledWith(expect.objectContaining({ how: 'move' }));
    drag.end(false);
  });

  it('goes back in its place when it is given up', () => {
    drag.start('next-step', AT);
    drag.move({ ...AT, translationX: 300 });
    expect(drag.end(false)).toBe(true);
    expect(port.onDrop).not.toHaveBeenCalled();
    expect(port.onHeld).toHaveBeenLastCalledWith(null);
    expect(frames).toEqual([]);
    // Nothing is held any more.
    expect(drag.end(true)).toBe(false);
    drag.move({ ...AT, translationX: 100 });
    expect(port.onDrop).not.toHaveBeenCalled();
  });

  it('is not taken while nothing can be moved, when it is not there, or with another held', () => {
    isStill = true;
    drag.start('next-step', AT);
    isStill = false;
    drag.start('gone', AT);
    new GridDrag().start('next-step', AT);
    expect(port.onHeld).not.toHaveBeenCalled();
    drag.start('next-step', AT);
    drag.start('phases', AT);
    expect(port.onHeld).toHaveBeenCalledTimes(1);
  });
});

describe('the page under a widget that is held near an end of it', () => {
  it('scrolls down to its end, and the widget with it', () => {
    drag.start('next-step', AT);
    pass(5);
    expect(port.scrollTo).not.toHaveBeenCalled();
    // The part in sight goes from 100 to 900 of the window.
    drag.move({ ...AT, absoluteY: 890 });
    pass(10);
    const offsets = port.scrollTo.mock.calls.map(([to]) => to);
    expect(offsets).toHaveLength(10);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(shift()[1]).toBeCloseTo((offsets.at(-1) as number) - 100);
    pass(500);
    expect(port.scrollTo.mock.calls.at(-1)).toEqual([1200]);
    drag.end(true);
    // 1100 of scroll, in rows of 60.
    expect(port.onDrop.mock.calls).toEqual([['next-step', { x: 0, y: 18 }]]);
  });

  it('scrolls up to its start, faster the nearer it is', () => {
    drag.start('next-step', AT);
    drag.move({ ...AT, absoluteY: 160 });
    pass(1);
    const slow = 100 - (port.scrollTo.mock.calls[0]?.[0] ?? 0);
    drag.move({ ...AT, absoluteY: 100 });
    pass(1);
    const fast = 100 - slow - (port.scrollTo.mock.calls[1]?.[0] ?? 0);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow);
    pass(100);
    expect(port.scrollTo.mock.calls.at(-1)).toEqual([0]);
  });

  it('stays until it is known where it is', () => {
    port.measureTop.mockImplementation(() => {});
    drag.start('next-step', { ...AT, absoluteY: 0 });
    pass(5);
    expect(port.scrollTo).not.toHaveBeenCalled();
  });
});
