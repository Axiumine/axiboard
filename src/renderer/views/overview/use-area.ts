// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The area the Overview is in: how wide it is, which says its shape, and which of its cards are in sight.
import { useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import { shapeFor, type OverviewShape } from '../../../../shared/src/overview/phone-layout';
import { present } from '../../../common/present';

/**
 * What `read` says of the width of an element, as it changes; `start` before that. An element that is not displayed has no
 * width: it keeps what it had. `read` stays the same function from one draw to the next.
 */
export function useOfWidth<T extends string | number>(ref: RefObject<HTMLElement | null>, start: T, read: (width: number) => T): T {
  const [value, setValue] = useState(start);
  useLayoutEffect(() => {
    const element = present(ref.current, 'element to measure');
    const measure = (width: number): void => {
      if (width > 0) setValue(read(width));
    };
    measure(element.getBoundingClientRect().width);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver((entries) => measure(present(entries.at(-1), 'width').contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, read]);
  return value;
}

/** The shape for the width of the area. */
export const useShape = (area: RefObject<HTMLElement | null>): OverviewShape => useOfWidth<OverviewShape>(area, 'grid', shapeFor);

/** The attribute of a card with the id of its widget. */
export const WIDGET_ATTRIBUTE = 'data-widget';

/**
 * Which of these widgets have a part of their card in sight; all of them where nobody can tell. With another `mode` their
 * cards are others: those in sight are in sight until those are looked at, and their sources are not read again for that.
 */
export function useOnScreen(area: RefObject<HTMLElement | null>, ids: readonly string[], mode: string): ReadonlySet<string> {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set<string>());
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') {
      setSeen(new Set(ids));
      return undefined;
    }
    setSeen((before) => new Set(ids.filter((id) => before.has(id))));
    const observer = new IntersectionObserver((entries) => {
      setSeen((before) => {
        const next = new Set(before);
        for (const { target, isIntersecting } of entries) {
          const id = present(target.getAttribute(WIDGET_ATTRIBUTE), WIDGET_ATTRIBUTE);
          if (isIntersecting) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    });
    for (const card of present(area.current, 'area of the Overview').querySelectorAll(`[${WIDGET_ATTRIBUTE}]`)) observer.observe(card);
    return () => observer.disconnect();
  }, [area, ids, mode]);
  return seen;
}
