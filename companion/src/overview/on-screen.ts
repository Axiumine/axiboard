// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { CardFit } from '@axiboard/shared/overview/fit';
import { GAP } from './fit';
import type { CardFrame } from './frames';

/** A card this far from the screen is read already: it has its content when the finger brings it in. */
const CLOSE = 240;

const NONE: ReadonlySet<string> = new Set();

type Heights = { measured: ReadonlyMap<string, number>; fit: CardFit };

/** The cards with a part between `from` and `to`. One not measured yet counts as high as it can be. */
function cardsBetween(frames: readonly CardFrame[], { measured, fit }: Heights, from: number, to: number): string[] {
  let next = 0;
  return frames.flatMap(({ id, h, top = next, height = measured.get(id) ?? fit.heightOf(h) }) => {
    next = top + height + GAP;
    return top < to && top + height > from ? id : [];
  });
}

const isSame = (a: ReadonlySet<string>, b: readonly string[]): boolean => a.size === b.length && b.every((id) => a.has(id));

/** What the Overview tells of where it is: how high a card came out, where the first one starts, and what part is in sight. */
export type Sight = {
  measured: (id: string, height: number) => void;
  started: (top: number) => void;
  scrolled: (offset: number) => void;
  sized: (height: number) => void;
};

/** Which widgets are on screen or close to it; none until the page knows how high it is. */
export function useOnScreen(frames: readonly CardFrame[], fit: CardFit): [ReadonlySet<string>, Sight] {
  const heights = useRef(new Map<string, number>());
  const view = useRef({ start: 0, offset: 0, height: 0 });
  const [seen, setSeen] = useState(NONE);
  const look = useCallback(() => {
    const { start, offset, height } = view.current;
    if (!height) return;
    const from = offset - start - CLOSE;
    const next = cardsBetween(frames, { measured: heights.current, fit }, from, from + height + 2 * CLOSE);
    setSeen((before) => (isSame(before, next) ? before : new Set(next)));
  }, [frames, fit]);
  useEffect(look, [look]);
  const sight = useMemo<Sight>(() => {
    const put = (change: Partial<{ start: number; offset: number; height: number }>) => {
      Object.assign(view.current, change);
      look();
    };
    return {
      // On a computer what is in a tab that is not in view tells that it is 0 high.
      measured: (id, height) => {
        if (!height) return;
        heights.current.set(id, height);
        look();
      },
      started: (start) => put({ start }),
      scrolled: (offset) => put({ offset }),
      sized: (height) => {
        if (height) put({ height });
      },
    };
  }, [look]);
  return [seen, sight];
}
