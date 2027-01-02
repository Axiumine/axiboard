// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The title of a diff stays over its lines while they scroll, on more rows where its buttons do not fit in one. What
// scrolls is told how high it is (--git-diff-head, style.css), so that what gets the focus is never left under it.

/** The ref of the title. */
export function tellHeadHeight(head: HTMLElement | null): (() => void) | undefined {
  // A page of a test has none.
  if (!head || typeof ResizeObserver === 'undefined') return undefined;
  const observer = new ResizeObserver(() => {
    // The pane in the History, the whole page in a window of its own.
    const scroller = head.closest<HTMLElement>('.git-changes-window') ?? head.closest<HTMLElement>('.git-diff-pane');
    scroller?.style.setProperty('--git-diff-head', `${head.offsetHeight}px`);
  });
  observer.observe(head);
  return () => observer.disconnect();
}
