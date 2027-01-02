// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a conversation stays scrolled to while its entries take their real height.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { present } from '../../../common/present';
import { keepPlace, stayAtEnd } from './keep-place';

let body: HTMLElement;
/** How tall each entry is now: a guess until it is drawn. */
let heights: number[];
let frames: (() => void)[];
const nextFrame = (): void => present(frames.shift(), 'frame that was asked for')();
const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/** The entries again, each as tall as said. */
function draw(tall: number[]): void {
  heights = tall;
  body.replaceChildren(...tall.map(() => document.createElement('p')));
  for (const [i, entry] of [...body.children].entries()) entry.getBoundingClientRect = () => new DOMRect(0, sum(heights.slice(0, i)) - body.scrollTop, 300, heights[i]);
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (frame: () => void) => frames.push(frame));
  body = document.createElement('div');
  Object.defineProperty(body, 'scrollHeight', { get: () => sum(heights) });
  draw([90, 90, 90]);
});
afterEach(() => vi.unstubAllGlobals());

describe('on the last entry', () => {
  test('stays there as the entries that come into sight grow, and stops after a few frames', () => {
    stayAtEnd(body);
    expect(body.scrollTop).toBe(270);
    heights = [90, 90, 400];
    nextFrame();
    expect(body.scrollTop).toBe(580);
    while (frames.length) nextFrame();
    heights = [90, 90, 900];
    expect(frames).toHaveLength(0);
    expect(body.scrollTop).toBe(580);
  });

  test.each(['wheel', 'pointerdown', 'keydown'])('leaves the place to the user at the first %s', (type) => {
    stayAtEnd(body);
    body.dispatchEvent(new Event(type));
    body.scrollTop = 10;
    nextFrame();
    expect([body.scrollTop, frames.length]).toEqual([10, 0]);
  });
});

describe('with entries that come in above', () => {
  test('the one at the top of what was in sight is where it was, and stays there as those above it grow', () => {
    body.scrollTop = 100; // ten pixels into the second of three
    const keep = keepPlace(body);
    draw([90, 90, 90, 90, 90]);
    keep();
    expect(body.scrollTop).toBe(280);
    heights = [90, 300, 90, 90, 90];
    nextFrame();
    expect(body.scrollTop).toBe(490);
  });

  test('past them all, it is the last one', () => {
    body.scrollTop = 270;
    const keep = keepPlace(body);
    draw([90, 90, 90, 90]);
    keep();
    expect(body.scrollTop).toBe(360);
  });

  test('with no entry, or none left, nothing moves', () => {
    draw([]);
    keepPlace(body)();
    expect(frames).toHaveLength(0);
    draw([90, 90]);
    const keep = keepPlace(body);
    draw([]);
    body.scrollTop = 5;
    keep();
    expect(body.scrollTop).toBe(5);
  });
});
