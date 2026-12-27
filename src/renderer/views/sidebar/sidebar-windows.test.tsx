// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page in two windows: the bridge that knows the detached sidebar's window, the lookups and listeners that reach it, the
// hooks that follow it, and the install that gives the sidebar its parts. The sidebar's window is an iframe's own window.
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const stubs = vi.hoisted(() => ({ fileDrop: vi.fn(), tips: vi.fn(), undock: vi.fn() }));
vi.mock('./files-drop', () => ({ startSidebarFileDrop: stubs.fileDrop }));
vi.mock('./tips', () => ({ startSidebarTips: stubs.tips }));
vi.mock('./undock', () => ({ startSidebarUndock: stubs.undock }));

import { installSidebarWindow, startSidebarWindowParts } from './install';
import { createSidebarBridge, currentSidebarBridge, installTwoWindows } from './two-windows';
import type { SidebarBridge } from './two-windows';
import * as lookups from './page-lookups';
import { OwnerDocumentContext, useGlobalEvent, useOwnerDocument, useSidebarWindow } from './owner-document';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { byId, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const g = unchecked<{ sidebarBridge?: unknown }>(globalThis);
let frame: HTMLIFrameElement;
let child: Window;
let bridge: SidebarBridge;

beforeEach(() => {
  frame = document.createElement('iframe');
  document.body.appendChild(frame);
  child = unchecked<Window>(frame.contentWindow);
  bridge = unchecked<SidebarBridge>(installTwoWindows(window));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  delete g.sidebarBridge;
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  vi.restoreAllMocks();
});

/** An event of `win`'s own kind, dispatched on `target` (a node of that window's document). */
function fire(win: Window, target: EventTarget, type: string): void {
  target.dispatchEvent(new (unchecked<typeof globalThis>(win).Event)(type, { bubbles: true }));
}

test("the page publishes its bridge; a project's window and a session's window have none", () => {
  expect(currentSidebarBridge()).toBe(bridge);
  setProjectWindowInfo({});
  expect(installTwoWindows(window)).toBeNull();
  expect(currentSidebarBridge()).toBeNull();
  setProjectWindowInfo(null);
  setSessionWindowInfo({ sessionId: 'a' });
  expect(installTwoWindows(window)).toBeNull();
  setSessionWindowInfo(null);
  g.sidebarBridge = 'not a bridge';
  expect(currentSidebarBridge()).toBeNull();
  const noDocument = unchecked<Window>({ document: undefined });
  expect(installTwoWindows(noDocument)).toBeNull();
});

test("the bridge opens the sidebar's window by name through the window's own open, if it has one", () => {
  const open = vi.fn().mockReturnValue(child);
  const fake = unchecked<Window>({ document, addEventListener: vi.fn(), open });
  expect(createSidebarBridge(fake).openWindow('side')).toBe(child);
  expect(open).toHaveBeenCalledWith('about:blank', 'side');
  open.mockReturnValue(null);
  expect(createSidebarBridge(fake).openWindow('side')).toBeNull();
  const none = unchecked<Window>({ document, addEventListener: vi.fn() });
  expect(createSidebarBridge(none).openWindow('side')).toBeNull();
});

test('the bridge knows where the user last pressed, and only while the sidebar is detached', () => {
  expect(bridge.window()).toBeNull();
  expect(bridge.activeWindow()).toBeNull();
  expect(bridge.justUsed()).toBe(false);
  const changed = vi.fn();
  const stop = bridge.subscribe(changed);
  bridge.attach(child);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(bridge.window()).toBe(child);
  expect(bridge.activeWindow()).toBeNull();

  fire(child, child.document.body, 'pointerdown');
  expect(bridge.activeWindow()).toBe(child);
  expect(bridge.justUsed()).toBe(true);
  expect(bridge.justUsed(0)).toBe(false);
  document.body.dispatchEvent(new Event('keydown', { bubbles: true }));
  expect(bridge.activeWindow()).toBeNull();

  stop();
  bridge.detach();
  expect(changed).toHaveBeenCalledTimes(1);
  bridge.detach();
  expect(bridge.window()).toBeNull();
});

test('a sidebar window that closed is no window of the page, and detaching it does not need it', () => {
  bridge.attach(child);
  Object.defineProperty(child, 'closed', { value: true, configurable: true });
  expect(bridge.window()).toBeNull();
  vi.spyOn(child, 'removeEventListener').mockImplementation(() => {
    throw new Error('gone');
  });
  expect(() => bridge.detach()).not.toThrow();
});

test('an element kept for reuse moves to the window of what it points at', () => {
  bridge.attach(child);
  const tip = document.createElement('div');
  document.body.appendChild(tip);
  const anchor = child.document.createElement('button');
  child.document.body.appendChild(anchor);
  bridge.bringTo(tip, anchor);
  expect(tip.ownerDocument).toBe(child.document);
  bridge.bringTo(tip, anchor);
  bridge.bringTo(tip, null);
  bridge.bringTo(tip, unchecked<Element>({ ownerDocument: { body: null } }));
  expect(tip.ownerDocument).toBe(child.document);
});

test('lookups find in this page, then in the sidebar window, once each', () => {
  document.body.innerHTML = '<div id="here" class="x"></div><iframe></iframe>';
  expect(lookups.sidebarWindow()).toBeNull();
  expect(lookups.sidebarDocument()).toBe(document);
  expect(lookups.byIdInPage('there')).toBeNull();
  expect(lookups.queryInPage('.y')).toBeNull();
  expect(lookups.queryAllInPage('.x')).toHaveLength(1);
  expect(lookups.containsInPage(null)).toBe(false);

  const frame2 = must(document.querySelector<HTMLIFrameElement>('iframe'));
  const other = unchecked<Window>(frame2.contentWindow);
  other.document.body.innerHTML = '<div id="there" class="y x"></div><button id="focus"></button>';
  bridge.attach(other);
  expect(lookups.sidebarWindow()).toBe(other);
  expect(lookups.sidebarDocument()).toBe(other.document);
  expect(lookups.byIdInPage('here')).toBe(document.getElementById('here'));
  expect(lookups.byIdInPage('there')).toBe(other.document.getElementById('there'));
  expect(lookups.byIdInPage('nowhere')).toBeNull();
  expect(lookups.queryInPage('.x')).toBe(document.getElementById('here'));
  expect(lookups.queryInPage('.y')).toBe(other.document.getElementById('there'));
  expect(lookups.queryInPage('.z')).toBeNull();
  expect(lookups.queryAllInPage('.x')).toHaveLength(2);
  expect(lookups.containsInPage(other.document.getElementById('there'))).toBe(true);
  expect(lookups.containsInPage(document.getElementById('here'))).toBe(true);
  expect(lookups.containsInPage(document.createElement('div'))).toBe(false);
});

test("a sidebar whose window is this page's own adds nothing to the lookups", () => {
  document.body.innerHTML = '<div class="x"></div>';
  g.sidebarBridge = { window: () => window };
  expect(lookups.queryAllInPage('.x')).toHaveLength(1);
  expect(lookups.byIdInPage('nothing')).toBeNull();
});

test('the focused element is the one of the window the user is working in', () => {
  document.body.innerHTML = '<input id="mine">';
  byId('mine').focus();
  expect(lookups.activeElementInPage()?.id).toBe('mine');
  const otherFrame = document.body.appendChild(document.createElement('iframe'));
  const other = unchecked<Window>(otherFrame.contentWindow);
  other.document.body.innerHTML = '<input id="theirs">';
  bridge.attach(other);
  expect(lookups.activeElementInPage()?.id).toBe('mine');
  fire(other, other.document.body, 'pointerdown');
  must(other.document.getElementById('theirs')).focus();
  expect(lookups.activeElementInPage()?.id).toBe('theirs');
  // Focus inside the other window makes its frame this page's active element.
  delete g.sidebarBridge;
  expect(lookups.activeElementInPage()).toBe(otherFrame);
});

test('a listener is on both windows while the sidebar is detached, and follows its coming and going', () => {
  const seen = vi.fn();
  const stop = lookups.listenOnBothWindows('window', 'ping', seen);
  window.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(1);
  bridge.attach(child);
  fire(child, child, 'ping');
  expect(seen).toHaveBeenCalledTimes(2);
  bridge.detach();
  fire(child, child, 'ping');
  expect(seen).toHaveBeenCalledTimes(2);
  bridge.attach(child);
  bridge.attach(child);
  fire(child, child, 'ping');
  expect(seen).toHaveBeenCalledTimes(3);
  stop();
  stop();
  window.dispatchEvent(new Event('ping'));
  fire(child, child, 'ping');
  expect(seen).toHaveBeenCalledTimes(3);
});

test('a listener that is gone from a window that closed is not missed, and the document can be the target', () => {
  const seen = vi.fn();
  bridge.attach(child);
  const stop = lookups.listenOnBothWindows('document', 'ping', seen, { capture: true });
  fire(child, child.document, 'ping');
  document.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(2);
  vi.spyOn(child.document, 'removeEventListener').mockImplementation(() => {
    throw new Error('gone');
  });
  bridge.detach();
  expect(() => stop()).not.toThrow();
  bridge.attach(child);
  const again = lookups.listenOnBothWindows('document', 'ping', seen);
  vi.spyOn(child.document, 'removeEventListener').mockImplementation(() => {
    throw new Error('gone');
  });
  expect(() => again()).not.toThrow();
});

test('a listener that runs once is gone from every window after its first call', () => {
  const seen = vi.fn();
  bridge.attach(child);
  lookups.listenOnBothWindows('window', 'ping', seen, { once: true });
  fire(child, child, 'ping');
  window.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(1);
});

test('without a bridge a listener is on this window only', () => {
  delete g.sidebarBridge;
  const seen = vi.fn();
  const stop = lookups.listenOnBothWindows('window', 'ping', seen);
  window.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(1);
  stop();
});

test("a fake window without a document of its own falls back on the page's document", () => {
  const seen = vi.fn();
  g.sidebarBridge = { window: () => unchecked<Window>({ addEventListener: () => {}, removeEventListener: () => {} }), subscribe: () => () => {} };
  const stop = lookups.listenOnBothWindows('document', 'ping', seen);
  document.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(1);
  stop();
});

test("a listener on this window only never reaches the sidebar's", () => {
  const seen = vi.fn();
  bridge.attach(child);
  const stop = lookups.listenOnThisWindow('window', 'ping', seen);
  fire(child, child, 'ping');
  expect(seen).not.toHaveBeenCalled();
  window.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(1);
  stop();
  window.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(1);
  const onDocument = lookups.listenOnThisWindow('document', 'ping', seen, { capture: true });
  document.dispatchEvent(new Event('ping'));
  expect(seen).toHaveBeenCalledTimes(2);
  onDocument();
});

test("the sidebar's window follows attach and detach, and is none without a bridge", () => {
  const { result } = renderHook(() => useSidebarWindow());
  expect(result.current).toBeNull();
  act(() => {
    bridge.attach(child);
  });
  expect(result.current).toBe(child);
  act(() => {
    bridge.detach();
  });
  expect(result.current).toBeNull();
  cleanup();
  delete g.sidebarBridge;
  const none = renderHook(() => useSidebarWindow());
  expect(none.result.current).toBeNull();
});

test("the sidebar's window is none when a page is drawn on a server", () => {
  bridge.attach(child);
  function Probe() {
    return <p>{useSidebarWindow() === null ? 'none' : 'some'}</p>;
  }
  expect(renderToString(<Probe />)).toContain('none');
});

test("the owner document is the one a tree provides, else the detached sidebar's, else this page's", () => {
  const { result } = renderHook(() => useOwnerDocument());
  expect(result.current).toBe(document);
  act(() => {
    bridge.attach(child);
  });
  expect(result.current).toBe(child.document);
  const provided = document.implementation.createHTMLDocument('x');
  const inContext = renderHook(() => useOwnerDocument(), { wrapper: ({ children }) => <OwnerDocumentContext.Provider value={provided}>{children}</OwnerDocumentContext.Provider> });
  expect(inContext.result.current).toBe(provided);
});

test('a global event in a component is heard in both windows with the latest handler, and no longer after unmount', () => {
  const first = vi.fn();
  const second = vi.fn();
  function Probe({ handler }: { handler: (event: Event) => void }) {
    useGlobalEvent('window', 'ping', handler, { passive: true });
    return null;
  }
  const { rerender, unmount } = render(<Probe handler={first} />);
  bridge.attach(child);
  window.dispatchEvent(new Event('ping'));
  expect(first).toHaveBeenCalledTimes(1);
  rerender(<Probe handler={second} />);
  fire(child, child, 'ping');
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  unmount();
  window.dispatchEvent(new Event('ping'));
  expect(second).toHaveBeenCalledTimes(1);
});

test('the sidebar starts its drop zone, tooltips and undock controls, in that order', () => {
  const order: string[] = [];
  stubs.fileDrop.mockImplementation(() => {
    order.push('drop');
  });
  stubs.tips.mockImplementation(() => {
    order.push('tips');
  });
  stubs.undock.mockImplementation((arg: unknown) => {
    order.push(arg === bridge ? 'undock' : 'wrong bridge');
  });
  startSidebarWindowParts();
  expect(order).toEqual(['drop', 'tips', 'undock']);
});

test('installing makes the bridge and starts the parts once, on the first DOMContentLoaded, before the other listeners', () => {
  delete g.sidebarBridge;
  stubs.fileDrop.mockReset();
  const add = vi.spyOn(window, 'addEventListener');
  installSidebarWindow();
  expect(currentSidebarBridge()).not.toBeNull();
  expect(add).toHaveBeenCalledWith('DOMContentLoaded', startSidebarWindowParts, { capture: true, once: true });
  window.dispatchEvent(new Event('DOMContentLoaded'));
  window.dispatchEvent(new Event('DOMContentLoaded'));
  expect(stubs.fileDrop).toHaveBeenCalledTimes(1);
});
