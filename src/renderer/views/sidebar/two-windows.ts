// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- One page, two windows: the sidebar's own window (R21; was legacy/sidebar-bridge.js) ---
// Detached (views/sidebar/undock.tsx), the sidebar's elements live in another
// window's document, while every module still runs here. The bridge (the page
// global `sidebarBridge`) knows that window and where the user last pressed
// (`lastIn`); it patches nothing (R21b part 2 removed the patches of this
// page's document and window). The page reaches the sidebar's window through:
//   - views/sidebar/page-lookups.ts (re-exported by owner-document.tsx):
//     byIdInPage, queryInPage, queryAllInPage, containsInPage,
//     activeElementInPage, listenOnBothWindows, listenOnThisWindow;
//   - views/sidebar/owner-document.tsx: useOwnerDocument, useGlobalEvent;
//   - ui/overlay-target.ts: menus in the window the user is in, dialogs here
//     bringing this window forward, confirm/alert over the window the user is in;
//   - views/sidebar/reveal.ts: the openers bring this window forward.
// Created at the end of the islands bundle (islands/index.tsx), where
// the old sidebar-bridge.js's tag was.
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { maybe } from '../../../common/maybe';

type Where = 'main' | 'child';

export interface SidebarBridge {
  /** The sidebar's window, or null. */
  window(): Window | null;
  openWindow(frameName: string): Window | null;
  /** From now on `other` is part of the page. */
  attach(other: Window): void;
  detach(): void;
  /** The sidebar's window while the user works in it (they last pressed there), else null. */
  activeWindow(): Window | null;
  /** The user has just pressed something in the sidebar's window. */
  justUsed(ms?: number): boolean;
  /** An element kept for reuse (a tooltip) moves to the window of what it points at. */
  bringTo(element: Element, anchor: Element | null | undefined): void;
  /** Hear attach and detach (the sidebar window coming or going); returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
}

/** What tells where the user is: a key, a pointer pressed, a context menu (capture phase). */
const PRESSES = ['pointerdown', 'keydown', 'contextmenu'] as const;

/** The bridge's watchers: `notify` tells each, `subscribe` adds one and returns what takes it out. */
function watcherSet() {
  const watchers = new Set<() => void>();
  return {
    notify: (): void => {
      for (const watcher of [...watchers]) watcher();
    },
    subscribe: (listener: () => void): (() => void) => {
      watchers.add(listener);
      return () => {
        watchers.delete(listener);
      };
    },
  };
}

function bringTo(element: Element, anchor: Element | null | undefined): void {
  const target = anchor?.ownerDocument;
  if (target?.body && element.ownerDocument !== target) target.body.appendChild(element);
}

export function createSidebarBridge(win: Window): SidebarBridge {
  // Taken before main.js replaces window.open with one that only opens links.
  const nativeOpen = typeof win.open === 'function' ? win.open.bind(win) : null;
  let child: Window | null = null;
  // Where the user last pressed a key or a button, and when.
  let lastIn: Where = 'main';
  let lastAt = 0;
  const { notify, subscribe } = watcherSet();

  const active = () => !!child && lastIn === 'child';

  const seen = (where: Where) => () => {
    lastIn = where;
    lastAt = Date.now();
  };
  const mainSeen = seen('main');
  for (const type of PRESSES) win.addEventListener(type, mainSeen, true);
  const childSeen = seen('child');

  return {
    window: () => (child && !child.closed ? child : null),
    openWindow: (frameName) => nativeOpen?.('about:blank', frameName) || null,
    attach(other) {
      child = other;
      for (const type of PRESSES) other.addEventListener(type, childSeen, true);
      notify();
    },
    detach() {
      const other = child;
      if (!other) return;
      child = null;
      lastIn = 'main';
      try {
        for (const type of PRESSES) other.removeEventListener(type, childSeen, { capture: true });
      } catch {
        /* the window is gone already */
      }
      notify();
    },
    activeWindow: () => (active() ? child : null),
    justUsed: (ms = 1500) => active() && Date.now() - lastAt < ms,
    bringTo,
    subscribe,
  };
}

/** What the page holds under `sidebarBridge` is the bridge (the overload says so). */
function bridgeOf(value: object): SidebarBridge;
function bridgeOf(value: object): object {
  return value;
}

/** The page's bridge (the global `sidebarBridge`), or null in a project's or a session's window and outside a page. */
export function currentSidebarBridge(): SidebarBridge | null {
  const value: unknown = Reflect.get(globalThis, 'sidebarBridge');
  return value && typeof value === 'object' ? bridgeOf(value) : null;
}

/**
 * Make the page's bridge, as the old sidebar-bridge.js's last statement did, and
 * publish it as `sidebarBridge`. A project's window and a session's window
 * have no sidebar to detach: there it is null.
 */
export function installTwoWindows(win: Window = window): SidebarBridge | null {
  // A test's window may have no document.
  const bridge = maybe(win.document) && !projectWindow() && !sessionWindow() ? createSidebarBridge(win) : null;
  Reflect.set(win, 'sidebarBridge', bridge);
  return bridge;
}
