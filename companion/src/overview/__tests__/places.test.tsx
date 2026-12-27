// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { Project } from '@/projects/model';
import { cellsOf } from '@axiboard/shared/overview/cells';
import { widthOfFigure } from '@axiboard/shared/overview/figures';
import { rowsThatFit } from '@axiboard/shared/overview/fit';
import type { Placed } from '@axiboard/shared/overview/types';
import { CARD_PADDING, cardScaleFor, figureLookFor, GAP } from '../fit';
import { framesOf, heightOfAll } from '../frames';
import { useOnScreen, type Sight } from '../on-screen';
import { projectOf, session } from '../testing/page';
import { placeTracks, trackGroups } from '../track-rows';

const { fit } = cardScaleFor(1);
const ITEMS: Placed[] = [
  { id: 'plan', x: 0, y: 0, w: 4, h: 4 },
  { id: 'phases', x: 4, y: 0, w: 8, h: 4 },
  { id: 'cihealth', x: 0, y: 4, w: 6, h: 3 },
  { id: 'overlap', x: 6, y: 4, w: 6, h: 5 },
];

describe('where each card is drawn', () => {
  it('is its place of the grid, with the same space on every side', () => {
    const frames = framesOf(cellsOf(ITEMS, 'grid'), 1200, fit);
    expect(frames.map(({ id }) => id)).toEqual(ITEMS.map(({ id }) => id));
    const [first, second, third, fourth] = frames as [Required<(typeof frames)[0]>, Required<(typeof frames)[0]>, Required<(typeof frames)[0]>, Required<(typeof frames)[0]>];
    expect(first).toMatchObject({ left: 0, top: 0 });
    expect(second.left - first.left - first.width).toBeCloseTo(GAP);
    expect(third.top - first.top - first.height).toBe(GAP);
    expect(second.left + second.width).toBeCloseTo(1200);
    expect(fourth.left + fourth.width).toBeCloseTo(1200);
    expect(heightOfAll(frames)).toBe(fourth.top + fourth.height);
  });

  it('is in two columns as high as the one beside it, or a whole row alone', () => {
    const frames = framesOf(cellsOf(ITEMS, 'two'), 700, fit);
    for (const frame of frames) {
      expect([700, (700 - GAP) / 2]).toContain(frame.width);
      const beside = frames.filter(({ top }) => top === frame.top);
      expect(beside).toHaveLength(frame.width === 700 ? 1 : 2);
      expect(new Set(beside.map(({ height }) => height)).size).toBe(1);
      expect(new Set(beside.map(({ left }) => left)).size).toBe(beside.length);
    }
    const rows = [...new Set(frames.map(({ top }) => top as number))];
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    for (const [i, top] of rows.entries()) {
      const above = frames.find((frame) => frame.top === rows[i - 1]);
      if (above) expect(top).toBe((above.top as number) + (above.height as number) + GAP);
    }
  });

  it('is one under the other on a phone, as high as its content', () => {
    const frames = framesOf(cellsOf(ITEMS, 'one'), 360, fit);
    expect(frames.map(({ left, width, top, height, grows }) => [left, width, top, height, grows])).toEqual(ITEMS.map(() => [0, 360, undefined, undefined, true]));
    expect(heightOfAll(frames)).toBeUndefined();
    expect(framesOf([], 360, fit)).toEqual([]);
  });
});

describe('the room of a card', () => {
  it('is for as many lines with a larger text, and what is pressed is never under 48', () => {
    const rowsIn = (scale: ReturnType<typeof cardScaleFor>, h: number) =>
      rowsThatFit(
        scale.fit.roomOf(h),
        Array.from({ length: 20 }, () => scale.fit.heights.row),
      );
    for (const size of [0.8, 1, 1.3, 1.6, 2, 3]) {
      const scale = cardScaleFor(size);
      for (const h of [2, 3, 4, 6, 8]) expect(rowsIn(scale, h)).toBeGreaterThanOrEqual(rowsIn(cardScaleFor(1), h));
      for (const part of ['row', 'tall', 'bar', 'more', 'trouble', 'field'] as const) expect(scale.fit.heights[part]).toBeGreaterThanOrEqual(48);
      // The lowest card has room for one line at least.
      expect(rowsIn(scale, 2)).toBe(1);
    }
    // Twice is the most.
    expect(cardScaleFor(3).font(14)).toBe(cardScaleFor(2).font(14));
    // A smaller text keeps its line.
    expect(cardScaleFor(0.8).line(20)).toBe(20);
    expect(cardScaleFor(0.8).font(14)).toBeLessThan(14);
  });

  it('counts a letter of Chinese, Japanese or Korean as two', () => {
    const { widthOf } = cardScaleFor(1);
    expect(widthOf('日本', 14)).toBeCloseTo(widthOf('abcd', 14));
    expect(widthOf('한국', 14)).toBeCloseTo(widthOf('abcd', 14));
    expect(CARD_PADDING).toBeGreaterThan(0);
  });

  it('writes a figure beside its word in a card of one line, and smaller', () => {
    const scale = cardScaleFor(1);
    const [over, beside] = [figureLookFor(scale, false), figureLookFor(scale, true)];
    expect(over.beside).toBeNull();
    expect(beside.beside).toBeGreaterThan(0);
    expect(beside.fonts.value.short).toBeLessThan(over.fonts.value.short);
  });

  it('gives a figure the room its bold digits need, also over a word shorter than they are', () => {
    const look = figureLookFor(cardScaleFor(1), false);
    // As measured in Axiboard Remote on a Mac: 0.65 of the size for a digit or a sign, 0.3 for a stroke.
    expect(widthOfFigure({ key: 'more', value: '+3', label: 'more' }, look)).toBeGreaterThanOrEqual(2 * 0.65 * 23);
    expect(widthOfFigure({ key: 'n', value: '3/6', label: '' }, look)).toBeGreaterThanOrEqual((2 * 0.65 + 0.3) * 23);
    // Its word is what it was.
    expect(widthOfFigure({ key: 'n', value: '1', label: 'waiting for you' }, look)).toBe(Math.ceil(cardScaleFor(1).widthOf('waiting for you', 12)));
  });
});

describe('the cards on screen', () => {
  let seen: ReadonlySet<string>;
  let sight: Sight;
  let root: ReturnType<typeof createRoot>;
  const cells = Array.from({ length: 10 }, (_, i) => ({ id: `w${i}`, h: 4, grows: true, place: { shape: 'one' as const } }));

  function Page({ frames }: { frames: ReturnType<typeof framesOf> }) {
    [seen, sight] = useOnScreen(frames, fit);
    return null;
  }
  const does = (what: () => void) =>
    act(async () => {
      what();
    });
  const names = () => [...seen].join(' ');

  beforeEach(async () => {
    root = createRoot();
    const frames = framesOf(cells, 360, fit);
    await act(async () => {
      root.render(<Page frames={frames} />);
    });
  });
  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
  });

  it('are none until the page is measured, then those in sight and close to it', async () => {
    expect(names()).toBe('');
    await does(() => sight.sized(0));
    expect(names()).toBe('');
    // A card not measured yet counts as high as it can be: 212 and 12.
    await does(() => sight.sized(400));
    expect(names()).toBe('w0 w1 w2');
    await does(() => sight.scrolled(1000));
    // From 760 to 1640.
    expect(names()).toBe('w3 w4 w5 w6 w7');
    await does(() => sight.started(300));
    expect(names()).toBe('w2 w3 w4 w5');
  });

  it('are more when they come out lower, and the same when a tab out of view says 0', async () => {
    await does(() => sight.sized(400));
    await does(() => {
      for (const { id } of cells) sight.measured(id, 88);
    });
    expect(names()).toBe('w0 w1 w2 w3 w4 w5 w6');
    const before = seen;
    await does(() => {
      for (const { id } of cells) sight.measured(id, 0);
      sight.sized(0);
    });
    expect(seen).toBe(before);
  });

  it('are looked at again when the widgets change', async () => {
    await does(() => sight.sized(400));
    const frames = framesOf([...cells].reverse(), 360, fit);
    await act(async () => {
      root.render(<Page frames={frames} />);
    });
    expect(names()).toBe('w9 w8 w7');
  });
});

describe('the tracks there is room for', () => {
  const at = (sessionId: string, day: number, more = {}) => session(sessionId, { modified: `2026-05-0${day}T10:00:00Z`, ...more });
  const project: Project = projectOf({
    sessions: [at('a', 1), at('b', 3), at('c', 2, { archived: true }), at('d', 4), session('e', { created: '2026-05-02T10:00:00Z' })],
    tracks: [
      { id: 't0', name: 'Done', status: 'done', sessions: [at('x', 1)] },
      { id: 't1', name: 'Cart', status: 'active', sessions: [1, 2, 3, 4, 5].map((day) => at(`c${day}`, day)) },
      { id: 't2', name: 'Empty', status: 'active', sessions: [] },
    ],
  });
  const sizes = { head: 40, row: 48, foot: 48 };
  const told = (room: number) => {
    const { shown, more } = placeTracks(trackGroups(project, { d: { until: null } }), room, sizes);
    return [shown.map(({ track, shown: rows }) => `${track?.name ?? 'General'}: ${rows.map(({ sessionId }) => sessionId).join(' ')}`.trim()), more];
  };

  it('come General first and the finished ones last, the latest session first and those for later after the others', () => {
    expect(trackGroups(project, { d: {} }).map(({ track, sessions }) => [track?.name ?? null, sessions.map(({ sessionId }) => sessionId).join(' ')])).toEqual([
      [null, 'b e a d'],
      ['Cart', 'c5 c4 c3 c2 c1'],
      ['Empty', ''],
      ['Done', 'x'],
    ]);
  });

  it('are whole, with the sessions of none of them counted', () => {
    // All of them: at most four of a track, and only the name of a finished one.
    expect(told(2000)).toEqual([['General: b e a d', 'Cart: c5 c4 c3 c2', 'Empty:', 'Done:'], 2]);
    // General takes 232, and a foot of 48 is always there.
    expect(told(48 + 232 + 40 + 100)).toEqual([['General: b e a d', 'Cart: c5 c4'], 4]);
    // A name with no room for a session of its own is not there.
    expect(told(48 + 232 + 60)).toEqual([['General: b e a d'], 6]);
    expect(told(60)).toEqual([[], 10]);
  });
});
