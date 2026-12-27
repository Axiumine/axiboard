// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { arrowHead, did, dragCrop, fit, handleAt, isDrawn, isEdited, pinch, redone, startHistory, toPhoto, toScreen, turnEdits, turnedSize, undone, wholePixels } from '../photo-page/geometry';

const photo = { width: 2000, height: 1000 };
const screen = { width: 400, height: 800 };

describe('a photo on screen', () => {
  it('is whole and in the middle, and a point goes there and back', () => {
    const view = fit({ x: 0, y: 0, ...photo }, screen, 20);
    expect(view).toEqual({ scale: 0.18, x: 20, y: 310 });
    expect(toPhoto(toScreen({ x: 123, y: 456 }, view), view)).toEqual({ x: expect.closeTo(123), y: expect.closeTo(456) });
  });

  it('shows the crop alone, as large', () => {
    const view = fit({ x: 500, y: 250, width: 1000, height: 500 }, screen, 0);
    expect(toScreen({ x: 500, y: 250 }, view)).toEqual({ x: 0, y: 300 });
    expect(toScreen({ x: 1500, y: 750 }, view)).toEqual({ x: 400, y: 500 });
  });

  it('grows under two fingers, with what is between them held there, and has its limits', () => {
    const start = { scale: 0.2, x: 0, y: 200 };
    const from = [
      { x: 100, y: 300 },
      { x: 200, y: 300 },
    ];
    const held = toPhoto({ x: 150, y: 300 }, start);
    const view = pinch(
      start,
      from,
      [
        { x: 60, y: 320 },
        { x: 260, y: 320 },
      ],
      0.2,
      2,
    );
    expect(view.scale).toBeCloseTo(0.4);
    expect(toScreen(held, view)).toEqual({ x: expect.closeTo(160), y: expect.closeTo(320) });
    expect(
      pinch(
        start,
        from,
        [
          { x: 149, y: 300 },
          { x: 151, y: 300 },
        ],
        0.2,
        2,
      ).scale,
    ).toBe(0.2);
  });
});

describe('the crop', () => {
  const crop = { x: 100, y: 100, width: 200, height: 100 };

  it('is taken by a corner, an edge or whole, and not from outside', () => {
    expect(handleAt(crop, { x: 102, y: 95 }, 24)).toBe('nw');
    expect(handleAt(crop, { x: 310, y: 205 }, 24)).toBe('se');
    expect(handleAt(crop, { x: 200, y: 90 }, 24)).toBe('n');
    expect(handleAt(crop, { x: 95, y: 150 }, 24)).toBe('w');
    expect(handleAt(crop, { x: 200, y: 150 }, 24)).toBe('move');
    expect(handleAt(crop, { x: 20, y: 150 }, 24)).toBeNull();
    // So small that every edge is in reach: the nearest corner.
    expect(handleAt({ x: 0, y: 0, width: 20, height: 20 }, { x: 18, y: 18 }, 24)).toBe('se');
  });

  it('stays in the photo, and keeps some size', () => {
    expect(dragCrop(crop, 'se', { x: 5000, y: 5000 }, photo, 40)).toEqual({ x: 100, y: 100, width: 1900, height: 900 });
    expect(dragCrop(crop, 'w', { x: 5000, y: 0 }, photo, 40)).toEqual({ x: 260, y: 100, width: 40, height: 100 });
    expect(dragCrop(crop, 'move', { x: -500, y: 5000 }, photo, 40)).toEqual({ x: 0, y: 900, width: 200, height: 100 });
  });

  it('is saved in whole pixels, none of them outside', () => {
    expect(wholePixels({ x: 10.6, y: 0.2, width: 1989.9, height: 1000.4 }, photo)).toEqual({ x: 11, y: 0, width: 1989, height: 1000 });
  });
});

describe('the edits', () => {
  it('turn with the photo, and four turns are none', () => {
    const edits = {
      turns: 0,
      crop: { x: 100, y: 200, width: 300, height: 400 },
      marks: [
        {
          shape: 'arrow',
          color: '#f00',
          width: 8,
          points: [
            { x: 0, y: 0 },
            { x: 2000, y: 1000 },
          ],
        },
      ],
    };
    const once = turnEdits(edits, photo);
    expect(once.crop).toEqual({ x: 400, y: 100, width: 400, height: 300 });
    expect(once.marks[0].points).toEqual([
      { x: 1000, y: 0 },
      { x: 0, y: 2000 },
    ]);
    let all = edits;
    for (let turn = 0; turn < 4; turn++) all = turnEdits(all, turnedSize(photo, turn));
    expect(all).toEqual(edits);
  });

  it('are undone and done again; a new one forgets what was undone', () => {
    const start = startHistory(photo);
    expect(isEdited(start.now, photo)).toBe(false);
    const one = did(start, { ...start.now, crop: { x: 0, y: 0, width: 10, height: 10 } });
    expect(isEdited(one.now, photo)).toBe(true);
    expect(undone(one).now).toBe(start.now);
    expect(redone(undone(one)).now).toBe(one.now);
    expect(did(undone(one), start.now).future).toEqual([]);
    expect(undone(start)).toBe(start);
    expect(redone(start)).toBe(start);
  });

  it('keep a dot of the pen, and not a shape of no size', () => {
    const mark = (shape, ...points) => ({ shape, color: '#f00', width: 10, points });
    expect(isDrawn(mark('pen', { x: 1, y: 1 }))).toBe(true);
    expect(isDrawn(mark('circle', { x: 1, y: 1 }, { x: 4, y: 3 }))).toBe(false);
    expect(isDrawn(mark('box', { x: 1, y: 1 }, { x: 40, y: 30 }))).toBe(true);
  });

  it('draw an arrow that points where the finger went', () => {
    const { tip, barbs, neck } = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 10);
    expect(tip).toEqual({ x: 100, y: 0 });
    expect(barbs[0].x).toBeCloseTo(barbs[1].x);
    expect(barbs[0].y).toBeCloseTo(-barbs[1].y);
    expect(neck.x).toBeGreaterThan(barbs[0].x);
    expect(neck.x).toBeLessThan(100);
  });
});
