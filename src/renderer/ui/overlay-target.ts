// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overlay routing (plan §2.8): where a menu, a popover, a dialog or a native
// confirm/alert opens, now that the sidebar can live in a window of its own
// (views/sidebar/undock.tsx) while every script runs in the main one. The table is
// the bridge's (views/sidebar/two-windows.ts), keyed by `lastIn`, the window the user last pressed in:
//
//   kind      | sidebar detached, user last in it         | otherwise
//   ----------+-------------------------------------------+-------------
//   'menu'    | the sidebar window's body (.ctx-menu,      | this body
//             | *-popover: portals with data-react-owned)  |
//   'dialog'  | this body, and the main window comes       | this body
//             | forward (api.revealMainFromSidebar(true))  |
//   confirm / | asked over the sidebar's window            | this window
//   alert     |                                            |
//
// React portals carry data-react-owned, which the bridge's body.appendChild
// skips (React places them itself); R21 keeps this table when the bridge goes.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode, ReactPortal } from 'react';
import { createPortal } from 'react-dom';
import { maybe } from '../../common/maybe';
import type { Optional } from '../../common/maybe';
import type { WindowApi } from '../../common/ipc/types';
import { currentSidebarBridge } from '../views/sidebar/two-windows';

export type OverlayKind = 'menu' | 'dialog';

/** The attribute that marks a node React placed (the bridge leaves it where it is). */
export const REACT_OWNED = 'data-react-owned';

/** The menu classes that open in the window the user is in (the two-windows bridge's menus). */
export const MENU_CLASSES = ['ctx-menu', 'new-session-popover', 'task-popover', 'ax-view-popover'] as const;

/** The other window the user is working in (the detached sidebar's, while they last pressed there), or null. */
export function lastInWindow(): Window | null {
  const bridge = currentSidebarBridge();
  if (!bridge || typeof bridge.activeWindow !== 'function') return null;
  return bridge.activeWindow();
}

export interface OverlayTarget {
  /** 'main' or 'child' (the detached sidebar's window). */
  lastIn: 'main' | 'child';
  /** The window whose document gets the overlay. */
  window: Window;
  document: Document;
  /** Where a portal goes. */
  body: HTMLElement;
}

/**
 * Where an overlay of this kind opens now (the routing table above). With
 * `reveal`, a dialog brings the main window forward, as the bridge does when
 * one is appended.
 */
export function overlayTarget(kind: OverlayKind, { here = window, reveal = false }: { here?: Window; reveal?: boolean } = {}): OverlayTarget {
  const other = lastInWindow();
  if (other && kind === 'menu') return { lastIn: 'child', window: other, document: other.document, body: other.document.body };
  if (other && kind === 'dialog' && reveal) revealMain(here);
  const doc = ownDocument(here);
  return { lastIn: other ? 'child' : 'main', window: here, document: doc, body: doc.body };
}

/** Bring the main window forward, where the page can ask for it (a test's window has no api, an older preload no such call). */
function revealMain(here: Window): void {
  const api = maybe<Optional<Pick<WindowApi, 'revealMainFromSidebar'>>>(here.api);
  void api?.revealMainFromSidebar?.(true);
}

/** The window's document; a test's fake window without one: the global document (what a bare `document.body` read). */
function ownDocument(here: Window): Document {
  return maybe(here.document) ?? document;
}

/** Is this node one the bridge routes as a menu or popover / as a dialog? (views/sidebar/two-windows.ts isMenu / isDialog) */
export function overlayKindOf(node: Element | null | undefined): OverlayKind | null {
  if (!node?.classList) return null;
  if (MENU_CLASSES.some((name) => node.classList.contains(name))) return 'menu';
  if (typeof node.className === 'string' && /-overlay(\s|$)/.test(node.className)) return 'dialog';
  return null;
}

/**
 * Put an overlay built outside React (a menu, a popover, a dialog's backdrop)
 * in the body of the window it opens in (the table above; a dialog brings the
 * main window forward) and return it. It is marked data-react-owned: placed by
 * its owner, the bridge leaves it there (and reveals nothing twice).
 */
export function placeOverlay<T extends Element>(node: T, kind: OverlayKind | null = overlayKindOf(node), { here = window }: { here?: Window } = {}): T {
  const target = overlayTarget(kind ?? 'dialog', { here, reveal: kind === 'dialog' });
  node.setAttribute(REACT_OWNED, '');
  target.body.appendChild(node);
  return node;
}

/**
 * This page's own body, for a node that is not an overlay (an island's host, a
 * drag image, a classless dialog container): it stays in the main window,
 * where the bridge left it, and brings nothing forward.
 */
export function pageBody(here: Window = window): HTMLElement {
  return ownDocument(here).body;
}

/** Append a node that is not an overlay to this page's own body (pageBody) and return it. */
export function appendToPageBody<T extends Node>(node: T, here: Window = window): T {
  return pageBody(here).appendChild(node);
}

/**
 * A React overlay's portal, in the body of the window it opens in, taken when
 * it mounts (useOverlayTarget: a dialog brings the main window forward). Its
 * top element carries data-react-owned (the caller puts it on).
 */
export function OverlayPortal({ kind, children }: { kind: OverlayKind; children?: ReactNode }): ReactPortal {
  const target = useOverlayTarget(kind);
  return createPortal(children, target.body);
}

/**
 * Whose confirm or alert answers here: `window`'s (the page), else the global one
 * (a test or a worker scope without a window; where the page is, they are the same).
 */
function asking(name: 'confirm' | 'alert', here?: Window): Pick<Window, 'alert' | 'confirm'> {
  if (here) return here;
  const win = typeof window === 'undefined' ? undefined : window;
  if (win && typeof win[name] === 'function') return win;
  return globalThis;
}

/** The native confirm(), asked over the window the user is in. */
export function confirmOnTarget(message?: string, here?: Window): boolean {
  const other = lastInWindow();
  if (other) return other.confirm(message);
  return asking('confirm', here).confirm(message);
}

/** The native alert(), shown over the window the user is in. */
export function alertOnTarget(message?: unknown, here?: Window): void {
  const other = lastInWindow();
  if (other) {
    other.alert(message);
    return;
  }
  asking('alert', here).alert(message);
}

/**
 * The overlay target for a React overlay, taken when it opens (a menu stays in
 * the window it opened in). `refresh()` takes it again.
 */
export function useOverlayTarget(kind: OverlayKind): OverlayTarget & { refresh: () => void; confirm: (message?: string) => boolean; alert: (message?: unknown) => void } {
  const [target, setTarget] = useState(() => overlayTarget(kind));
  // A dialog opened while the user works in the sidebar's window brings the main one forward, once per mount.
  const revealed = useRef(false);
  useEffect(() => {
    if (kind !== 'dialog' || revealed.current) return;
    revealed.current = true;
    overlayTarget(kind, { reveal: true });
  }, [kind]);
  const refresh = useCallback(() => setTarget(overlayTarget(kind)), [kind]);
  return { ...target, refresh, confirm: confirmOnTarget, alert: alertOnTarget };
}
