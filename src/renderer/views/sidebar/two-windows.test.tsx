// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bridge between the page and the sidebar's own window: which window the user is in, and who hears the window come and go.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mode = vi.hoisted(() => ({ project: false, session: false }));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => mode.project, sessionWindow: () => mode.session }));

import { createSidebarBridge, currentSidebarBridge, installTwoWindows } from './two-windows';
import { unchecked } from '../../../../testing/stand-in';
import { partly } from '../../../../testing/stand-in';

let frame: HTMLIFrameElement;
let child: Window;

beforeEach(() => {
  mode.project = false;
  mode.session = false;
  frame = document.createElement('iframe');
  document.body.append(frame);
  child = unchecked<Window>(frame.contentWindow);
});

afterEach(() => {
  frame.remove();
  vi.useRealTimers();
  delete (unchecked<{ sidebarBridge?: unknown }>(globalThis)).sidebarBridge;
});

describe('openWindow', () => {
  test('opens a blank window with the frame name the page had before it was patched', () => {
    const open = vi.fn(() => child);
    const win = unchecked<Window>({ open, addEventListener: vi.fn() });
    const bridge = createSidebarBridge(win);
    expect(bridge.openWindow('axiboard-sidebar')).toBe(child);
    expect(open).toHaveBeenCalledWith('about:blank', 'axiboard-sidebar');
  });

  test('a page that cannot open windows, or a blocked one, gives null', () => {
    expect(createSidebarBridge(unchecked<Window>({ addEventListener: vi.fn() })).openWindow('x')).toBeNull();
    const blocked = unchecked<Window>({ open: () => null, addEventListener: vi.fn() });
    expect(createSidebarBridge(blocked).openWindow('x')).toBeNull();
  });
});

describe('attach and detach', () => {
  test('the window is known while it is open, and not once it is closed', () => {
    const bridge = createSidebarBridge(window);
    expect(bridge.window()).toBeNull();
    bridge.attach(child);
    expect(bridge.window()).toBe(child);
    Object.defineProperty(child, 'closed', { value: true, configurable: true });
    expect(bridge.window()).toBeNull();
    delete (child as { closed?: boolean }).closed;
  });

  test('the watchers hear both, until they leave', () => {
    const bridge = createSidebarBridge(window);
    const heard = vi.fn();
    const off = bridge.subscribe(heard);
    bridge.attach(child);
    bridge.detach();
    expect(heard).toHaveBeenCalledTimes(2);
    off();
    bridge.attach(child);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('a detach with nothing attached tells nobody', () => {
    const bridge = createSidebarBridge(window);
    const heard = vi.fn();
    bridge.subscribe(heard);
    bridge.detach();
    expect(heard).not.toHaveBeenCalled();
  });

  test('a window that is gone already does not stop the detach', () => {
    const bridge = createSidebarBridge(window);
    const gone = partly<Window>({
      addEventListener: vi.fn(),
      removeEventListener: () => { throw new Error('the window is gone'); },
    });
    bridge.attach(gone);
    const heard = vi.fn();
    bridge.subscribe(heard);
    bridge.detach();
    expect(heard).toHaveBeenCalledOnce();
    expect(bridge.window()).toBeNull();
  });
});

describe('where the user is', () => {
  test('a press in the sidebar window makes it the active one, a press in the page gives it back', () => {
    const bridge = createSidebarBridge(window);
    bridge.attach(child);
    expect(bridge.activeWindow()).toBeNull();
    child.dispatchEvent(new Event('pointerdown'));
    expect(bridge.activeWindow()).toBe(child);
    window.dispatchEvent(new Event('keydown'));
    expect(bridge.activeWindow()).toBeNull();
    child.dispatchEvent(new Event('contextmenu'));
    expect(bridge.activeWindow()).toBe(child);
  });

  test('a detached sidebar window is no longer heard, and the user is back in the page', () => {
    const bridge = createSidebarBridge(window);
    bridge.attach(child);
    child.dispatchEvent(new Event('keydown'));
    bridge.detach();
    expect(bridge.activeWindow()).toBeNull();
    child.dispatchEvent(new Event('keydown'));
    expect(bridge.activeWindow()).toBeNull();
  });

  test('with no sidebar window nobody is active, whatever was pressed', () => {
    const bridge = createSidebarBridge(window);
    window.dispatchEvent(new Event('pointerdown'));
    expect(bridge.activeWindow()).toBeNull();
    expect(bridge.justUsed()).toBe(false);
  });

  test('justUsed holds for a moment after a press in the sidebar window', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
    const bridge = createSidebarBridge(window);
    bridge.attach(child);
    child.dispatchEvent(new Event('pointerdown'));
    expect(bridge.justUsed()).toBe(true);
    vi.setSystemTime(new Date('2026-06-15T12:00:01.400Z'));
    expect(bridge.justUsed()).toBe(true);
    vi.setSystemTime(new Date('2026-06-15T12:00:01.600Z'));
    expect(bridge.justUsed()).toBe(false);
    expect(bridge.justUsed(5000)).toBe(true);
  });
});

describe('bringTo', () => {
  test('an element goes to the window of what it points at', () => {
    const bridge = createSidebarBridge(window);
    const element = document.createElement('div');
    document.body.append(element);
    const anchor = child.document.createElement('button');
    child.document.body.append(anchor);
    bridge.bringTo(element, anchor);
    expect(element.ownerDocument).toBe(child.document);
    expect(element.parentElement).toBe(child.document.body);
  });

  test('an element already in that window, or an anchor that is not there, stays', () => {
    const bridge = createSidebarBridge(window);
    const element = document.createElement('div');
    const home = document.createElement('section');
    home.append(element);
    document.body.append(home);
    const anchor = document.createElement('button');
    bridge.bringTo(element, anchor);
    expect(element.parentElement).toBe(home);
    bridge.bringTo(element, null);
    bridge.bringTo(element, undefined);
    expect(element.parentElement).toBe(home);
  });

  test('an anchor whose document has no body leaves the element where it is', () => {
    const bridge = createSidebarBridge(window);
    const element = document.createElement('div');
    const other = document.implementation.createDocument(null, 'root');
    bridge.bringTo(element, other.documentElement);
    expect(element.ownerDocument).toBe(document);
  });
});

describe('currentSidebarBridge', () => {
  test('the bridge the page made, or null', () => {
    expect(currentSidebarBridge()).toBeNull();
    (unchecked<{ sidebarBridge?: unknown }>(globalThis)).sidebarBridge = 'not a bridge';
    expect(currentSidebarBridge()).toBeNull();
    (unchecked<{ sidebarBridge?: unknown }>(globalThis)).sidebarBridge = null;
    expect(currentSidebarBridge()).toBeNull();
    const made = installTwoWindows(window);
    expect(currentSidebarBridge()).toBe(made);
  });
});

describe('installTwoWindows', () => {
  test('the main window gets a bridge, published as sidebarBridge', () => {
    const bridge = installTwoWindows(window);
    expect(bridge).not.toBeNull();
    expect((unchecked<{ sidebarBridge?: unknown }>(window as unknown)).sidebarBridge).toBe(bridge);
  });

  test('a project\'s window and a session\'s window have no sidebar to detach', () => {
    mode.project = true;
    expect(installTwoWindows(window)).toBeNull();
    expect((unchecked<{ sidebarBridge?: unknown }>(window as unknown)).sidebarBridge).toBeNull();
    mode.project = false;
    mode.session = true;
    expect(installTwoWindows(window)).toBeNull();
  });

  test('a window with no document has none either', () => {
    const win = unchecked<Window>({});
    expect(installTwoWindows(win)).toBeNull();
    expect((unchecked<{ sidebarBridge?: unknown }>(win as unknown)).sidebarBridge).toBeNull();
  });

  test('it defaults to this window', () => {
    expect(installTwoWindows()).not.toBeNull();
  });
});
