// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the user can see all of what a typed number or a yes is for, which the engine is told, as the desktop's pages
// tell it (views/confirmations/answer-guards.ts): drawn whole and read to its end, nothing over it, no dialog open, and
// somebody at the terminal.
import { Renderable, type CliRenderer } from '@opentui/core';
import { useBlur, useFocus, useRenderer } from '@opentui/react';
import { useEffect, useRef, type RefObject } from 'react';
import { inSight } from '../../ui/guards';
import { useShell } from '../../ui/hooks';
import { useTyped } from '../../ui/prepared';
import { SEEN_MS } from '../terminal/seen';

/** How often it is looked at: the engine forgets it after a second and a half (src/main/manage/sight.ts). */
const LOOK_MS = 250;
/** Where a part is looked at, as parts of its width and of its height. */
const POINTS = [0, 0.25, 0.5, 0.75, 1];

const isIn = (inner: Renderable | undefined, outer: Renderable): boolean => {
  for (let at = inner ?? null; at; at = at.parent) if (at === outer) return true;
  return false;
};

const along = (start: number, length: number, share: number): number => start + Math.floor((length - 1) * share);

/** Whether something else is on top there: not the part, nothing of it, and no box that holds it. */
function isOver(hit: Renderable | undefined, part: Renderable): boolean {
  return hit !== undefined && !isIn(hit, part) && !isIn(part, hit);
}

/** Whether nothing is drawn over it at any of the points looked at, as a card or a box would be. */
function uncovered(renderer: CliRenderer, part: Renderable): boolean {
  const isClear = (x: number, y: number): boolean => !isOver(Renderable.renderablesByNumber.get(renderer.hitTest(x, y)), part);
  return POINTS.every((across) => POINTS.every((down) => isClear(along(part.x, part.width, across), along(part.y, part.height, down))));
}

/** False while the terminal has no focus, or nobody pressed a key for as long as a session's terminal stays seen. */
function useThere(): () => boolean {
  const typed = useTyped();
  const last = useRef({ presses: typed.presses, at: Date.now(), away: false });
  useFocus(() => {
    last.current = { presses: typed.presses, at: Date.now(), away: false };
  });
  useBlur(() => {
    last.current.away = true;
  });
  return () => {
    if (typed.presses !== last.current.presses) last.current = { presses: typed.presses, at: Date.now(), away: false };
    return !last.current.away && Date.now() - last.current.at < SEEN_MS;
  };
}

/**
 * Says every quarter of a second that all of `part` can be seen and was read to its end (`isRead`), while it is so, and
 * once that it is not when it no longer is. `say` is the same function for the same thing, and null where nothing said
 * counts. Answers whether the part is drawn where it can be seen now, as a yes asks.
 */
export function useInSight(part: RefObject<Renderable | null>, say: ((isInSight: boolean) => void) | null, isRead: boolean): () => boolean {
  const renderer = useRenderer();
  const { keysFree } = useShell();
  const isThere = useThere();
  const seen = (): boolean => {
    const drawn = part.current;
    return drawn !== null && keysFree && isThere() && inSight(drawn) && uncovered(renderer, drawn);
  };
  const told = (): boolean => isRead && seen();
  const latest = useRef({ seen, told });
  latest.current = { seen, told };
  useEffect(() => {
    if (!say) return undefined;
    let was = false;
    const timer = setInterval(() => {
      const is = latest.current.told();
      if (is || was) say(is);
      was = is;
    }, LOOK_MS);
    return () => {
      clearInterval(timer);
      if (was) say(false);
    };
  }, [say]);
  return () => latest.current.seen();
}
