// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Detaching the sidebar into its own window and back: the controller, its buttons and the rail it leaves in the main window.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { SidebarBridge } from './two-windows';

const closers = vi.hoisted(() => ({
  closeContextMenu: vi.fn(),
  closeTaskPopover: vi.fn(),
  closeSessionsViewPopover: vi.fn(),
  hideSessionHoverPreview: vi.fn(),
}));
const sidebarPage = vi.hoisted(() => ({ stop: vi.fn(), ready: Promise.resolve(), build: vi.fn() }));
vi.mock('../../ui/context-menu', () => ({ closeContextMenu: closers.closeContextMenu }));
vi.mock('../sessions-tab/sessions-tab', () => ({ closeSessionsViewPopover: closers.closeSessionsViewPopover }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ hideSessionHoverPreview: closers.hideSessionHoverPreview }) }));
vi.mock('../task-runner/task-runner', () => ({ closeTaskPopover: closers.closeTaskPopover }));
vi.mock('./sidebar-page', async (original) => ({
  ...(await original<typeof import('./sidebar-page')>()),
  buildSidebarPage: sidebarPage.build,
}));

import { SidebarUndock, SidebarUndockControls, sidebarUndock, startSidebarUndock } from './undock';

const api = {
  focusSidebarWindow: vi.fn(),
  closeSidebarWindow: vi.fn(),
  getSidebarWindowOnTop: vi.fn(() => Promise.resolve(false)),
  setSidebarWindowOnTop: vi.fn((onTop: boolean) => Promise.resolve(onTop)),
  onSidebarWindowCloseRequested: vi.fn(),
};

interface FakeBridge extends SidebarBridge {
  current: Window | null;
  attached: ReturnType<typeof vi.fn>;
  detached: ReturnType<typeof vi.fn>;
  openWindow: ReturnType<typeof vi.fn<(frameName: string) => Window | null>>;
}

interface Fixture {
  main: HTMLElement;
  sidebar: HTMLElement;
  handle: HTMLElement;
  strip: HTMLElement;
  collapse: HTMLElement;
  bridge: FakeBridge;
  frame: HTMLIFrameElement;
  other: Window;
}

function fixture(): Fixture {
  document.body.innerHTML = '<div id="main"><div id="sidebar"><div id="sidebar-tabs"><button id="sidebar-collapse-btn"></button></div></div><div id="sidebar-resize-handle"></div></div>';
  const main = document.getElementById('main') as HTMLElement;
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const other = frame.contentWindow as Window;
  other.document.body.innerHTML = '<div id="app-container"></div>';
  const bridge = {
    current: null as Window | null,
    attached: vi.fn(),
    detached: vi.fn(),
    window() { return this.current; },
    openWindow: vi.fn(() => other),
    attach(win: Window) { this.current = win; this.attached(win); },
    detach() { this.current = null; this.detached(); },
    activeWindow: () => null,
    justUsed: () => false,
    bringTo: vi.fn(),
    subscribe: () => () => {},
  };
  return {
    main, frame, other, bridge,
    sidebar: document.getElementById('sidebar') as HTMLElement,
    handle: document.getElementById('sidebar-resize-handle') as HTMLElement,
    strip: document.getElementById('sidebar-tabs') as HTMLElement,
    collapse: document.getElementById('sidebar-collapse-btn') as HTMLElement,
  };
}

let fx: Fixture;
let undock: SidebarUndock;

beforeEach(() => {
  vi.clearAllMocks();
  window.api = api as unknown as typeof window.api;
  api.getSidebarWindowOnTop.mockImplementation(() => Promise.resolve(false));
  sidebarPage.ready = Promise.resolve();
  sidebarPage.build.mockImplementation(() => ({ ready: sidebarPage.ready, stop: sidebarPage.stop }));
  localStorage.clear();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => { callback(0); return 0; });
  fx = fixture();
  undock = new SidebarUndock(fx.bridge, fx.sidebar, fx.handle);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.body.className = '';
});

describe('the controller', () => {
  test('it starts attached, with the pin not known', () => {
    expect(undock.current).toEqual({ detached: false, onTop: null });
    expect(undock.isHere()).toBe(true);
  });

  test('watchers hear every change of the state, until they leave', () => {
    const heard = vi.fn();
    const off = undock.subscribe(heard);
    undock.showPin(1);
    expect(undock.current).toEqual({ detached: false, onTop: true });
    undock.showPin(0);
    expect(undock.current.onTop).toBe(false);
    off();
    undock.showPin(true);
    expect(heard).toHaveBeenCalledTimes(2);
  });

  test('detach opens the window, builds its page, moves the sidebar in and tells everyone', async () => {
    fx.sidebar.classList.add('collapsed');
    api.getSidebarWindowOnTop.mockImplementation(() => Promise.resolve(true));
    await undock.detach();
    expect(fx.bridge.openWindow).toHaveBeenCalledWith('axiboard-sidebar');
    expect(sidebarPage.build).toHaveBeenCalledWith(fx.other.document);
    expect(fx.sidebar.classList.contains('collapsed')).toBe(false);
    expect(fx.sidebar.parentElement).toBe(fx.other.document.getElementById('app-container'));
    expect(undock.isHere()).toBe(false);
    expect(fx.bridge.attached).toHaveBeenCalledWith(fx.other);
    expect(document.body.classList.contains('sidebar-detached')).toBe(true);
    expect(undock.current.detached).toBe(true);
    expect(localStorage.getItem('sidebarDetached')).toBe('1');
    expect(closers.closeContextMenu).toHaveBeenCalledOnce();
    expect(closers.closeTaskPopover).toHaveBeenCalledOnce();
    expect(closers.closeSessionsViewPopover).toHaveBeenCalledOnce();
    expect(closers.hideSessionHoverPreview).toHaveBeenCalledOnce();
    await vi.waitFor(() => { expect(undock.current.onTop).toBe(true); });
  });

  test('a detach while the window is open brings that window forward', async () => {
    fx.bridge.current = fx.other;
    await undock.detach();
    expect(api.focusSidebarWindow).toHaveBeenCalledOnce();
    expect(fx.bridge.openWindow).not.toHaveBeenCalled();
  });

  test('a second detach while the first one waits for the styles does nothing', async () => {
    let finish: () => void = () => {};
    sidebarPage.ready = new Promise<void>((done) => { finish = done; });
    const first = undock.detach();
    await undock.detach();
    expect(fx.bridge.openWindow).toHaveBeenCalledTimes(1);
    finish();
    await first;
    expect(undock.current.detached).toBe(true);
  });

  test('a window the browser refused leaves the sidebar where it is, and the next detach can try again', async () => {
    fx.bridge.openWindow.mockReturnValueOnce(null);
    await undock.detach();
    expect(sidebarPage.build).not.toHaveBeenCalled();
    expect(undock.current.detached).toBe(false);
    await undock.detach();
    expect(undock.current.detached).toBe(true);
  });

  test('a window closed while its styles loaded is let go', async () => {
    Object.defineProperty(fx.other, 'closed', { value: true, configurable: true });
    await undock.detach();
    expect(sidebarPage.stop).toHaveBeenCalledOnce();
    expect(undock.isHere()).toBe(true);
    expect(fx.bridge.attached).not.toHaveBeenCalled();
    delete (fx.other as { closed?: boolean }).closed;
  });

  test('a storage that is off, a pin that cannot be read and a window without its container change nothing', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('storage off'); });
    api.getSidebarWindowOnTop.mockImplementation(() => Promise.reject(new Error('no answer')));
    fx.other.document.getElementById('app-container')?.remove();
    await undock.detach();
    expect(undock.current.detached).toBe(true);
    expect(undock.current.onTop).toBeNull();
  });

  test('a window closed behind the page\'s back brings the sidebar home without forgetting the detach', async () => {
    await undock.detach();
    localStorage.setItem('sidebarDetached', '1');
    fx.other.dispatchEvent(new Event('pagehide'));
    expect(undock.isHere()).toBe(true);
    expect(localStorage.getItem('sidebarDetached')).toBe('1');
    expect(fx.sidebar.nextElementSibling).toBe(fx.handle);
    expect(document.body.classList.contains('sidebar-detached')).toBe(false);
  });

  test('attach puts the sidebar back before its handle, forgets the detach and closes the window', async () => {
    await undock.detach();
    api.closeSidebarWindow.mockClear();
    undock.attach();
    expect(undock.isHere()).toBe(true);
    expect(sidebarPage.stop).toHaveBeenCalledOnce();
    expect(fx.bridge.detached).toHaveBeenCalledOnce();
    expect(fx.sidebar.nextElementSibling).toBe(fx.handle);
    expect(localStorage.getItem('sidebarDetached')).toBeNull();
    expect(api.closeSidebarWindow).toHaveBeenCalledOnce();
    expect(undock.current.detached).toBe(false);
  });

  test('attach with a storage that is off still brings it home', async () => {
    await undock.detach();
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('storage off'); });
    undock.attach();
    expect(undock.isHere()).toBe(true);
  });

  test('an attach while the sidebar is here does nothing', () => {
    undock.attach();
    expect(fx.bridge.detached).not.toHaveBeenCalled();
    expect(api.closeSidebarWindow).not.toHaveBeenCalled();
  });

  test('an attach for a sidebar with no document does nothing', () => {
    const lost = new SidebarUndock(fx.bridge, { ownerDocument: null } as unknown as HTMLElement, fx.handle);
    lost.attach();
    expect(fx.bridge.detached).not.toHaveBeenCalled();
  });

  test('toggle detaches from the main window and attaches from the other', async () => {
    undock.toggle();
    await vi.waitFor(() => { expect(undock.current.detached).toBe(true); });
    undock.toggle();
    expect(undock.current.detached).toBe(false);
  });

  test('togglePin asks for the opposite of what it knows and shows the answer', async () => {
    await undock.togglePin();
    expect(api.setSidebarWindowOnTop).toHaveBeenLastCalledWith(true);
    expect(undock.current.onTop).toBe(true);
    await undock.togglePin();
    expect(api.setSidebarWindowOnTop).toHaveBeenLastCalledWith(false);
    expect(undock.current.onTop).toBe(false);
  });

  test('a close request brings the sidebar home first, or closes the empty window', async () => {
    undock.closeRequested();
    expect(api.closeSidebarWindow).toHaveBeenCalledOnce();
    await undock.detach();
    api.closeSidebarWindow.mockClear();
    undock.closeRequested();
    expect(undock.isHere()).toBe(true);
    expect(api.closeSidebarWindow).toHaveBeenCalledOnce();
  });
});

describe('the buttons and the rail', () => {
  function controls(strip: Element | null = fx.strip, railHost: Element | null = fx.main) {
    return render(<SidebarUndockControls undock={undock} collapseButton={fx.collapse} strip={strip} railHost={railHost} />);
  }

  test('the pin and the detach button go before "Hide sidebar", the rail before the sidebar', () => {
    controls();
    expect([...fx.strip.children].map(el => el.id)).toEqual(['sidebar-pin-btn', 'sidebar-detach-btn', 'sidebar-collapse-btn']);
    expect(fx.sidebar.previousElementSibling?.id).toBe('sidebar-dock-rail');
    expect(document.querySelector('#sidebar-dock-rail')?.children).toHaveLength(2);
  });

  test('the pin shows what is known: nothing, kept above, or let go', () => {
    controls();
    const pin = () => document.getElementById('sidebar-pin-btn') as HTMLElement;
    expect(pin().hasAttribute('aria-pressed')).toBe(false);
    expect(pin().title).toBe('Keep above other windows');
    expect(pin().className).toBe('sidebar-window-btn');
    act(() => { undock.showPin(true); });
    expect(pin().getAttribute('aria-pressed')).toBe('true');
    expect(pin().title).toBe('Kept above other windows: click to let it go behind them');
    expect(pin().className).toBe('sidebar-window-btn on');
    act(() => { undock.showPin(false); });
    expect(pin().getAttribute('aria-pressed')).toBe('false');
    expect(pin().title).toBe('Keep above other windows');
  });

  test('the pin button toggles the pin', async () => {
    controls();
    fireEvent.click(document.getElementById('sidebar-pin-btn') as HTMLElement);
    await vi.waitFor(() => { expect(api.setSidebarWindowOnTop).toHaveBeenCalledWith(true); });
  });

  test('the detach button says what it will do, and does it', async () => {
    controls();
    // The strip goes with the sidebar to the other window: it is looked up there.
    const button = () => fx.strip.querySelector<HTMLElement>('#sidebar-detach-btn') as HTMLElement;
    expect(button().title).toBe('Detach sidebar into its own window');
    fireEvent.click(button());
    await vi.waitFor(() => { expect(button().title).toBe('Attach the sidebar to the main window'); });
    fireEvent.click(button());
    expect(button().title).toBe('Detach sidebar into its own window');
  });

  test('the rail attaches the sidebar, or shows its window', async () => {
    controls();
    await undock.detach();
    fireEvent.click(document.getElementById('sidebar-show-btn') as HTMLElement);
    expect(api.focusSidebarWindow).toHaveBeenCalledOnce();
    fireEvent.click(document.getElementById('sidebar-attach-btn') as HTMLElement);
    expect(undock.isHere()).toBe(true);
  });

  test('without a strip or a place for the rail they are not drawn', () => {
    controls(null, null);
    expect(document.getElementById('sidebar-pin-btn')).toBeNull();
    expect(document.getElementById('sidebar-dock-rail')).toBeNull();
  });
});

describe('startSidebarUndock', () => {
  test('a page with no bridge, or without its elements, has no undock', () => {
    expect(startSidebarUndock(null)).toBeNull();
    for (const id of ['sidebar', 'sidebar-resize-handle', 'sidebar-collapse-btn']) {
      const fresh = fixture();
      fresh.main.querySelector(`#${id}`)?.remove();
      expect(startSidebarUndock(fresh.bridge)).toBeNull();
    }
  });

  test('it makes the controller, draws the buttons and listens for the close request', () => {
    const started = startSidebarUndock(fx.bridge);
    expect(started).toBeInstanceOf(SidebarUndock);
    expect(sidebarUndock()).toBe(started);
    expect(document.getElementById('sidebar-detach-btn')).not.toBeNull();
    expect(api.onSidebarWindowCloseRequested).toHaveBeenCalledWith(started?.closeRequested);
    expect(started?.current.detached).toBe(false);
  });

  test('a sidebar left detached opens detached again', async () => {
    localStorage.setItem('sidebarDetached', '1');
    const started = startSidebarUndock(fx.bridge);
    await vi.waitFor(() => { expect(started?.current.detached).toBe(true); });
  });

  test('a storage that is off starts attached', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('storage off'); });
    expect(startSidebarUndock(fx.bridge)?.current.detached).toBe(false);
  });
});
