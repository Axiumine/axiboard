// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A bar of tabs that scrolls sideways, for React code: the same box, arrows,
// fades and behaviour as bindScrollingTabs (scrolling-tabs.ts, projects-view.js's
// twin). The bar is the element the children go in:
//
//   <ScrollingTabs className="ws-tabs" activeSelector=".ws-tab.active" scrollLeft={kept}>{tabs}</ScrollingTabs>
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode, RefObject } from 'react';
import { chevronLeft, chevronRight, revealActiveTab, scrollByArrow, syncScrollFades, wheelSideways } from './scrolling-tabs';

export interface ScrollingTabsProps {
  /** The bar's class (ws-tabs, editor-tabs…), and any other attributes it needs. */
  className?: string;
  role?: string;
  /** The open tab, kept in sight. */
  activeSelector: string;
  /** Where the bar starts (the scroll it had before it was drawn again). */
  scrollLeft?: number;
  children?: ReactNode;
  /** The bar's element, for the parent. */
  barRef?: (el: HTMLDivElement | null) => void;
  /** A value that changes when the bar is drawn again in place: it then starts from `scrollLeft` and shows the open tab again, as a new bar did. */
  revealKey?: unknown;
}

function ScrollArrow({
  bar,
  side,
  step,
  icon,
}: Readonly<{
  bar: RefObject<HTMLDivElement | null>;
  side: 'left' | 'right';
  step: number;
  icon: (s?: number) => string;
}>): ReactElement {
  return (
    <button
      type="button"
      className={`tabs-arrow tabs-arrow--${side}`}
      tabIndex={-1}
      title={`Scroll the tabs ${side}`}
      aria-label={`Scroll the tabs ${side}`}
      // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the icon is a chevron from the app's own SVG table (PICONS)
      dangerouslySetInnerHTML={{ __html: icon(12) }}
      onClick={() => {
        if (bar.current) scrollByArrow(bar.current, step);
      }}
    />
  );
}

/** The wheel scrolls the bar sideways, and a new size of it or of a tab shows the open tab again. */
function useWheelAndResize(bar: RefObject<HTMLDivElement | null>, activeSelector: string): void {
  useEffect(() => {
    const tabs = bar.current;
    /* v8 ignore if -- the ref of the bar is set before the effect runs */ if (!tabs) return undefined;
    const onWheel = (e: WheelEvent) => wheelSideways(tabs, e);
    tabs.addEventListener('wheel', onWheel, { passive: false });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        revealActiveTab(tabs, activeSelector);
        syncScrollFades(tabs);
      });
      observer.observe(tabs);
      for (const item of tabs.children) observer.observe(item);
    }
    return () => {
      tabs.removeEventListener('wheel', onWheel);
      observer?.disconnect();
    };
  }, [bar, activeSelector]);
}

export function ScrollingTabs({ className, role, activeSelector, scrollLeft = 0, children, barRef, revealKey }: Readonly<ScrollingTabsProps>): ReactElement {
  const bar = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const tabs = bar.current;
    /* v8 ignore if -- the ref of the bar is set before the layout effect runs */ if (!tabs) return;
    tabs.scrollLeft = scrollLeft;
    revealActiveTab(tabs, activeSelector);
    syncScrollFades(tabs);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrollLeft is where the bar starts, not a value it follows
  }, [activeSelector, revealKey]);

  // A render gives the bar its className again: the fades follow what it has now.
  useLayoutEffect(() => {
    /* v8 ignore else -- the ref of the bar is set before the layout effect runs */ if (bar.current) syncScrollFades(bar.current);
  });

  useWheelAndResize(bar, activeSelector);

  return (
    <div className="tabs-scroll">
      <div
        className={className}
        role={role}
        ref={(el) => {
          bar.current = el;
          barRef?.(el);
        }}
        onScroll={() => {
          if (bar.current) syncScrollFades(bar.current);
        }}
      >
        {children}
      </div>
      <ScrollArrow bar={bar} side="left" step={-1} icon={chevronLeft} />
      <ScrollArrow bar={bar} side="right" step={1} icon={chevronRight} />
    </div>
  );
}
