// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tells the main process which project the user is looking at, on any of its tabs, for what is new since the last visit
// (src/main/overview/visits.ts): when its page comes into view, once a minute while it stays there, and when it is left,
// hidden or closed.
import { optionalApi } from '../../state/optional-api';

const MINUTE = 60_000;

let seen: string | null = null;

/** The page's project and its element. The page gives them as it starts: it imports this module, which imports nothing of it. */
interface VisitedPage {
  project: () => { id: string } | null | undefined;
  viewer: () => HTMLElement | null | undefined;
}

let page: VisitedPage = { project: () => null, viewer: () => null };

/** The project whose page is on screen, in a window that can be seen. */
function inView(): string | null {
  const viewer = page.viewer();
  if (!viewer || viewer.style.display === 'none' || document.visibilityState === 'hidden') return null;
  return page.project()?.id ?? null;
}

function tell(projectId: string, isInView: boolean): void {
  // The next minute tells it again: an answer that failed is not for the user.
  optionalApi()?.seeProject?.(projectId, isInView).catch(() => {});
}

function follow(next: string | null): void {
  if (next === seen) return;
  if (seen) tell(seen, false);
  seen = next;
  if (next) tell(next, true);
}

let isDue = false;

/** The project's page was drawn, shown or hidden: the visit follows it, once it is as it will stay (a change of tab hides the page and shows it again). */
export function followVisit(): void {
  if (isDue) return;
  isDue = true;
  queueMicrotask(() => {
    isDue = false;
    follow(inView());
  });
}

/** Once, as the page starts: what no draw of the page says, that time goes by and that the window is hidden or closed. */
export function installProjectVisit(visited: VisitedPage): void {
  page = visited;
  document.addEventListener('visibilitychange', followVisit);
  window.addEventListener('pagehide', () => { follow(null); });
  setInterval(() => {
    const before = seen;
    follow(inView());
    if (seen && seen === before) tell(seen, true);
  }, MINUTE);
}
