// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The layout the popover scenarios of dialogs.fixtures.ts give the page: jsdom lays nothing out.
/// <reference lib="dom" />
import { element } from '../read';
import type { Op } from './dialogs.fixtures';

/** The layout jsdom does not have: a popover is 200 by 120, everything else has no size. */
export function installLayout(win: Window & typeof globalThis): void {
  const proto = win.HTMLElement.prototype;
  Object.defineProperty(proto, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('new-session-popover') ? 120 : 0;
    },
  });
  Object.defineProperty(proto, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('new-session-popover') ? 200 : 0;
    },
  });
}

/** Put the popover's anchor and the window size where the scenario says. */
export function placeAnchor(win: Window & typeof globalThis, op: Extract<Op, { op: 'popover' }>): HTMLElement {
  const anchor = element(win.document.querySelector('#anchor'));
  const rect = op.anchor || { top: 0, bottom: 0, left: 0 };
  anchor.getBoundingClientRect = () => ({ ...rect, right: rect.left, width: 0, height: rect.bottom - rect.top, x: rect.left, y: rect.top, toJSON: () => ({}) });
  const view = op.viewport || { width: 1024, height: 768 };
  Object.defineProperty(win, 'innerWidth', { configurable: true, value: view.width });
  Object.defineProperty(win, 'innerHeight', { configurable: true, value: view.height });
  return anchor;
}
