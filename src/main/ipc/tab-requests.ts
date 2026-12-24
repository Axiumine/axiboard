// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview in a project's own window asks of the window of another tab ('tab-window-action'). A window that was
// just opened, or is loading again, would lose it: it waits until that page says that it shows its project.
import type { Event, WebContents, WebContentsDidStartNavigationEventParams } from 'electron';

type Navigation = Event<WebContentsDidStartNavigationEventParams>;

/** What is used of a page. */
type TabPage = Pick<WebContents, 'send' | 'on' | 'off'>;

export class TabRequests {
  readonly #ready = new WeakSet<TabPage>();
  readonly #waiting = new WeakMap<TabPage, (readonly unknown[])[]>();

  ask(page: TabPage, request: readonly unknown[]): void {
    if (this.#ready.has(page)) page.send('tab-window-action', ...request);
    else this.#waiting.set(page, [...(this.#waiting.get(page) ?? []), request]);
  }

  /** The page shows its project, until it is loaded again. */
  ready(page: TabPage): void {
    if (!this.#ready.has(page)) {
      const leave = ({ isMainFrame, isSameDocument }: Navigation): void => {
        if (!isMainFrame || isSameDocument) return;
        page.off('did-start-navigation', leave);
        this.#ready.delete(page);
      };
      page.on('did-start-navigation', leave);
      this.#ready.add(page);
    }
    const waiting = this.#waiting.get(page) ?? [];
    this.#waiting.delete(page);
    for (const request of waiting) this.ask(page, request);
  }
}
