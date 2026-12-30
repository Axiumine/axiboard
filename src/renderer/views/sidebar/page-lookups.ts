// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page in two windows, outside React (R21; R21b part 2): lookups and
// listeners that reach the detached sidebar's window, for modules that are not
// React (the app shell, the theme, a keymap). views/sidebar/owner-document.tsx
// re-exports them beside its hooks.
//   - sidebarWindow(), sidebarDocument(): the sidebar's window and document now;
//   - byIdInPage(), queryInPage(), queryAllInPage(), containsInPage(),
//     activeElementInPage(): lookups in this page's document, then in the
//     sidebar window's (what the patched document lookups found before R21b);
//   - listenOnBothWindows(): a listener on this window (or document) and on the
//     sidebar window's while it exists, following attach and detach (`once`:
//     once in all); listenOnThisWindow(): on this window only.
import { currentSidebarBridge } from './two-windows';
import { maybe } from '../../../common/maybe';
import type { Optional } from '../../../common/maybe';

export type GlobalTarget = 'window' | 'document';

/** A listener of whatever its event's type gives (a KeyboardEvent for 'keydown'): a method's parameter is not held to Event. */
export type AnyEventListener = { heard(event: Event): void }['heard'];

const noop = () => {};

/** The sidebar's own window while it is detached, else null. */
export function sidebarWindow(): Window | null {
  return currentSidebarBridge()?.window() ?? null;
}

/** The document the sidebar is in now: its own window's while detached, else this page's. */
export function sidebarDocument(): Document {
  return sidebarWindow()?.document ?? document;
}

/** The sidebar window's document while detached (and not this page's), else null. */
function otherDocument(): Document | null {
  const other = sidebarWindow()?.document ?? null;
  return other && other !== document ? other : null;
}

/** The ids of the <select>s the views look up. */
type SelectId = 'projects-group-select' | 'files-filter-select' | 'plans-group-select' | 'plans-sort-select';

/** The element with this id in this page's document, else in the sidebar window's. */
export function byIdInPage(id: SelectId): HTMLSelectElement | null;
export function byIdInPage(id: string): HTMLElement | null;
export function byIdInPage(id: string): HTMLElement | null {
  return document.getElementById(id) ?? otherDocument()?.getElementById(id) ?? null;
}

/** The first match in this page's document, else in the sidebar window's: the app's selectors match HTML elements. */
export function queryInPage(selector: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(selector) ?? otherDocument()?.querySelector<HTMLElement>(selector) ?? null;
}

/** Every match, in this page's document and then in the sidebar window's. */
export function queryAllInPage<E extends Element = Element>(selector: string): E[] {
  const found = Array.from(document.querySelectorAll<E>(selector));
  const other = otherDocument();
  if (!other) return found;
  // The two documents hold different nodes: nothing is found twice.
  for (const element of Array.from(other.querySelectorAll<E>(selector))) found.push(element);
  return found;
}

/** Is the node in this page, in either window? */
export function containsInPage(node: Node | null | undefined): boolean {
  if (!node) return false;
  return document.contains(node) || !!otherDocument()?.contains(node);
}

/** The focused element of the window the user is working in (the sidebar's while they last pressed there). */
export function activeElementInPage(): Element | null {
  const active = currentSidebarBridge()?.activeWindow() ?? null;
  return (active ? active.document : document).activeElement;
}

function targetOf(win: Window, target: GlobalTarget): EventTarget {
  if (target === 'window') return win;
  // A test's fake window without a .document of its own: the global document, as the bare `document.addEventListener` it replaces.
  return maybe(win.document) ?? document;
}

/**
 * `listener` on this window's (or document's) `type`, and on the sidebar
 * window's while it is detached; returns the unsubscribe. With `once`, once in
 * all the windows.
 */
export function listenOnBothWindows(target: GlobalTarget, type: string, listener: AnyEventListener, options: Optional<AddEventListenerOptions> = {}): () => void {
  const bridge = currentSidebarBridge();
  const here = window;
  const capture = !!options.capture;
  const opts: AddEventListenerOptions = { capture, ...(options.passive === undefined ? {} : { passive: options.passive }) };
  let other: Window | null = null;
  let stopped = false;
  const handler: EventListener = (event) => {
    if (options.once) stop();
    listener(event);
  };
  const follow = () => {
    const now = bridge?.window() ?? null;
    if (now === other) return;
    if (other) {
      try {
        targetOf(other, target).removeEventListener(type, handler, { capture });
      } catch {
        /* gone */
      }
    }
    other = now;
    if (other) targetOf(other, target).addEventListener(type, handler, opts);
  };
  targetOf(here, target).addEventListener(type, handler, opts);
  const unwatch = bridge ? bridge.subscribe(follow) : noop;
  follow();
  function stop() {
    if (stopped) return;
    stopped = true;
    unwatch();
    targetOf(here, target).removeEventListener(type, handler, { capture });
    if (other) {
      try {
        targetOf(other, target).removeEventListener(type, handler, { capture });
      } catch {
        /* gone */
      }
    }
    other = null;
  }
  return stop;
}

/**
 * `listener` on this window's (or document's) `type` only, never on the
 * sidebar window's; returns the unsubscribe.
 */
export function listenOnThisWindow(target: GlobalTarget, type: string, listener: AnyEventListener, options: AddEventListenerOptions = {}): () => void {
  const handler: EventListener = listener;
  targetOf(window, target).addEventListener(type, handler, options);
  return () => targetOf(window, target).removeEventListener(type, handler, { capture: !!options.capture });
}
