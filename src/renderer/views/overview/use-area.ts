// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The area the Overview is in: how wide it is, which says its shape, and which of its cards are in sight.
import { useEffect, useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';
import { shapeFor, type OverviewShape } from '../../../../shared/src/overview/phone-layout';

/** The shape for the width of the area, as it changes. An area that is not displayed has no width: it keeps the shape it had. */
export function useShape(area: RefObject<HTMLElement | null>): OverviewShape {
  const [shape, setShape] = useState<OverviewShape>('grid');
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return undefined;
    const measure = (width: number): void => { if (width > 0) setShape(shapeFor(width)); };
    measure(element.getBoundingClientRect().width);
    if (typeof ResizeObserver !== 'function') return undefined;
    const observer = new ResizeObserver(entries => measure(entries.at(-1)?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, [area]);
  return shape;
}

/** The attribute of a card with the id of its widget. */
export const WIDGET_ATTRIBUTE = 'data-widget';

/** Which of these widgets have a part of their card in sight; all of them where nobody can tell. */
export function useOnScreen(area: RefObject<HTMLElement | null>, ids: readonly string[]): ReadonlySet<string> {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set<string>());
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') {
      setSeen(new Set(ids));
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      setSeen((before) => {
        const next = new Set(before);
        for (const { target, isIntersecting } of entries) {
          const id = target.getAttribute(WIDGET_ATTRIBUTE) ?? '';
          if (isIntersecting) next.add(id);
          else next.delete(id);
        }
        return next;
      });
    });
    for (const card of area.current?.querySelectorAll(`[${WIDGET_ATTRIBUTE}]`) ?? []) observer.observe(card);
    return () => {
      observer.disconnect();
      setSeen(new Set<string>());
    };
  }, [area, ids]);
  return seen;
}
