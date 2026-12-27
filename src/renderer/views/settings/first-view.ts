// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings are drawn whole, with every tab, so that the search finds what is
// in each. What costs something to know waits here for the user to look at it.
import * as React from 'react';

/** Calls `seen` once, when the element first comes into view. */
function whenSeen(element: Element | null, seen: () => void): (() => void) | undefined {
  if (typeof IntersectionObserver === 'undefined' || !element) return undefined;
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    seen();
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
  };
}

/** Calls `seen` once, when the element first comes into view. */
export function useFirstView(element: React.RefObject<HTMLElement | null>, seen: () => void): void {
  React.useEffect(() => whenSeen(element.current, seen), [element, seen]);
}

/** Whether the tab of this section was looked at since the page opened; the section itself, in a page without tabs. */
export function useTabSeen(section: React.RefObject<HTMLElement | null>): boolean {
  const [isSeen, setSeen] = React.useState(false);
  React.useEffect(
    () =>
      whenSeen(section.current?.closest('.settings-pane') ?? section.current, () => {
        setSeen(true);
      }),
    [section],
  );
  return isSeen;
}
