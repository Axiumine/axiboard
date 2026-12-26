// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's document and the page's listeners in both windows (R21).
//
// Detached, the sidebar lives in its own window's document while every script
// runs in the main one. Nothing patches the page's document (R21b part 2);
// the page reaches the sidebar's window through these:
//   - useOwnerDocument(): the document the sidebar is in now (OwnerDocumentContext
//     when a tree provides one, else the sidebar window's while it is detached,
//     else this page's);
//   - useGlobalEvent('window' | 'document', type, handler): a listener on this
//     window (or document) AND on the sidebar window's while it exists, added
//     and removed as it comes and goes;
//   - listenOnBothWindows(...): the same outside React (a keymap service, a
//     module's own listeners), returning the unsubscribe;
//   - listenOnThisWindow(...): a listener on this window only, on purpose (one
//     added before the bridge, which never heard the sidebar's window: R21b
//     keeps it so);
//   - sidebarDocument(), byIdInPage(), queryInPage(), queryAllInPage(),
//     containsInPage(), activeElementInPage(): lookups outside React, in this
//     page's document and then in the sidebar window's (R21b: what the patched
//     document lookups found).
import { createContext, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { currentSidebarBridge } from './two-windows';
import { listenOnBothWindows, sidebarWindow } from './page-lookups';
import type { AnyEventListener, GlobalTarget } from './page-lookups';

export type { GlobalTarget } from './page-lookups';
export {
  sidebarWindow, sidebarDocument, byIdInPage, queryInPage, queryAllInPage, containsInPage, activeElementInPage,
  listenOnBothWindows, listenOnThisWindow,
} from './page-lookups';

/** The document a tree renders in (the main page's, or the detached sidebar's). */
export const OwnerDocumentContext = createContext<Document | null>(null);

const noop = () => {};

function subscribeBridge(listener: () => void): () => void {
  const bridge = currentSidebarBridge();
  return bridge ? bridge.subscribe(listener) : noop;
}

/** The sidebar's window, following attach and detach. */
export function useSidebarWindow(): Window | null {
  return useSyncExternalStore(subscribeBridge, sidebarWindow, () => null);
}

/** The document the sidebar's UI is in now. */
export function useOwnerDocument(): Document {
  const provided = useContext(OwnerDocumentContext);
  const other = useSidebarWindow();
  return provided ?? other?.document ?? document;
}

/** listenOnBothWindows for a component: added on mount, removed on unmount, always calling the latest handler. */
export function useGlobalEvent(target: GlobalTarget, type: string, handler: AnyEventListener, options: { capture?: boolean; passive?: boolean } = {}): void {
  const latest = useRef(handler);
  latest.current = handler;
  const { capture = false, passive } = options;
  useLayoutEffect(() => listenOnBothWindows(target, type, (event) => latest.current(event), { capture, passive }), [target, type, capture, passive]);
}
