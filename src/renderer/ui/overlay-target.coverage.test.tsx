// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Overlay routing: which window an overlay opens in, what the bridge routes as a menu or a dialog, the native confirm and alert
// over the window the user is in, and the hook a React overlay takes its target from.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { OverlayPortal, alertOnTarget, appendToPageBody, confirmOnTarget, lastInWindow, overlayKindOf, overlayTarget, pageBody, placeOverlay, REACT_OWNED, useOverlayTarget } from './overlay-target';
import type { OverlayTarget } from './overlay-target';
import { partly, unchecked } from '../../../testing/stand-in';

/** A sidebar window of its own: a document without a view, with a confirm and an alert that record what they are asked. */
function sidebarWindow() {
  const asked: string[] = [];
  const doc = document.implementation.createHTMLDocument('sidebar');
  const win = {
    document: doc,
    confirm: (message?: string) => {
      asked.push(`confirm ${message}`);
      return true;
    },
    alert: (message: string) => {
      asked.push(`alert ${message}`);
    },
  };
  Reflect.set(globalThis, 'sidebarBridge', { activeWindow: () => win });
  return { win: partly<Window>(win), doc, asked };
}

beforeEach(() => {
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  Reflect.deleteProperty(globalThis, 'sidebarBridge');
  Reflect.deleteProperty(window, 'api');
  vi.restoreAllMocks();
});

describe('lastInWindow', () => {
  test('is null without a bridge, with a bridge that cannot say, and the other window when it can', () => {
    expect(lastInWindow()).toBeNull();
    Reflect.set(globalThis, 'sidebarBridge', {});
    expect(lastInWindow()).toBeNull();
    Reflect.set(globalThis, 'sidebarBridge', { activeWindow: () => null });
    expect(lastInWindow()).toBeNull();
    const { win } = sidebarWindow();
    expect(lastInWindow()).toBe(win);
  });
});

describe('overlayTarget', () => {
  test("is this window's body in the main window", () => {
    expect(overlayTarget('menu')).toMatchObject({ lastIn: 'main', window, document, body: document.body });
  });

  test("is the sidebar window's body for a menu there, and this body for a dialog, which brings the main window forward on request", () => {
    const { win, doc } = sidebarWindow();
    expect(overlayTarget('menu')).toMatchObject({ lastIn: 'child', window: win, body: doc.body });
    const reveal = vi.fn();
    Reflect.set(window, 'api', { revealMainFromSidebar: reveal });
    expect(overlayTarget('dialog')).toMatchObject({ lastIn: 'child', body: document.body });
    expect(reveal).not.toHaveBeenCalled();
    overlayTarget('dialog', { reveal: true });
    expect(reveal).toHaveBeenCalledWith(true);
  });

  test('a dialog revealed with no api, or no reveal function, asks nothing', () => {
    sidebarWindow();
    expect(() => overlayTarget('dialog', { reveal: true })).not.toThrow();
    Reflect.set(window, 'api', {});
    expect(() => overlayTarget('dialog', { reveal: true })).not.toThrow();
  });

  test('a stand-in window without a document is the global document', () => {
    const fake = unchecked<Window>({});
    expect(overlayTarget('menu', { here: fake }).body).toBe(document.body);
    expect(pageBody(fake)).toBe(document.body);
  });
});

describe('overlayKindOf', () => {
  test('knows the menu classes, the overlay (dialog) classes and nothing else', () => {
    const make = (className: string) => Object.assign(document.createElement('div'), { className });
    expect(overlayKindOf(null)).toBeNull();
    expect(overlayKindOf(undefined)).toBeNull();
    expect(overlayKindOf(unchecked<Element>({}))).toBeNull();
    for (const name of ['ctx-menu', 'new-session-popover', 'task-popover', 'ax-view-popover']) expect(overlayKindOf(make(name))).toBe('menu');
    expect(overlayKindOf(make('confirm-overlay'))).toBe('dialog');
    expect(overlayKindOf(make('a x-overlay'))).toBe('dialog');
    expect(overlayKindOf(make('overlay-part'))).toBeNull();
    expect(overlayKindOf(make(''))).toBeNull();
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('x-overlay');
    expect(overlayKindOf(svg)).toBeNull();
  });
});

describe('placeOverlay', () => {
  test('marks a menu as React-owned and puts it in the window it opens in', () => {
    const { doc } = sidebarWindow();
    const menu = document.createElement('div');
    menu.className = 'ctx-menu';
    expect(placeOverlay(menu)).toBe(menu);
    expect(menu.hasAttribute(REACT_OWNED)).toBe(true);
    expect(menu.parentNode).toBe(doc.body);
  });

  test('a dialog backdrop (or a node of no kind) goes in this body and reveals the main window', () => {
    sidebarWindow();
    const reveal = vi.fn();
    Reflect.set(window, 'api', { revealMainFromSidebar: reveal });
    const backdrop = document.createElement('div');
    backdrop.className = 'ask-overlay';
    placeOverlay(backdrop);
    expect(backdrop.parentNode).toBe(document.body);
    expect(reveal).toHaveBeenCalledTimes(1);
    const plain = document.createElement('div');
    placeOverlay(plain);
    expect(plain.parentNode).toBe(document.body);
    placeOverlay(document.createElement('div'), 'menu', { here: window });
  });

  test("appendToPageBody keeps a node in this page's own body", () => {
    sidebarWindow();
    const node = document.createElement('div');
    expect(appendToPageBody(node)).toBe(node);
    expect(node.parentNode).toBe(document.body);
  });
});

describe('confirm and alert', () => {
  test("ask over the window the user is in, or this window's own", () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    expect(confirmOnTarget('Sure?')).toBe(false);
    alertOnTarget('Careful');
    expect(confirm).toHaveBeenCalledWith('Sure?');
    expect(alert).toHaveBeenCalledWith('Careful');
    const { asked } = sidebarWindow();
    expect(confirmOnTarget('Sure there?')).toBe(true);
    alertOnTarget('Careful there');
    expect(asked).toEqual(['confirm Sure there?', 'alert Careful there']);
  });

  test('ask through the window given, when one is', () => {
    const here = partly<Window>({ confirm: vi.fn(() => true), alert: vi.fn() });
    expect(confirmOnTarget('Q', here)).toBe(true);
    alertOnTarget('A', here);
    expect(here.confirm).toHaveBeenCalledWith('Q');
    expect(here.alert).toHaveBeenCalledWith('A');
  });

  test('without a window.confirm, or without a window, the global one is asked', () => {
    const global = vi.fn(() => true);
    vi.stubGlobal('confirm', undefined);
    vi.stubGlobal('window', { confirm: undefined });
    vi.stubGlobal('confirm', global);
    expect(confirmOnTarget('Q')).toBe(true);
    vi.stubGlobal('window', undefined);
    expect(confirmOnTarget('Q2')).toBe(true);
    expect(global).toHaveBeenCalledTimes(2);
  });
});

describe('useOverlayTarget and OverlayPortal', () => {
  function Probe({ kind, onTarget }: { kind: 'menu' | 'dialog'; onTarget: (t: ReturnType<typeof useOverlayTarget>) => void }) {
    const target = useOverlayTarget(kind);
    onTarget(target);
    return null;
  }

  test('a menu takes its target when it opens and again on refresh', () => {
    let seen: (OverlayTarget & { refresh: () => void; confirm: unknown; alert: unknown }) | undefined;
    render(
      <Probe
        kind="menu"
        onTarget={(t) => {
          seen = t;
        }}
      />,
    );
    expect(seen?.lastIn).toBe('main');
    const { doc } = sidebarWindow();
    expect(seen?.lastIn).toBe('main');
    act(() => seen?.refresh());
    expect(seen?.lastIn).toBe('child');
    expect(seen?.body).toBe(doc.body);
    expect(seen?.confirm).toBe(confirmOnTarget);
    expect(seen?.alert).toBe(alertOnTarget);
  });

  test('a dialog brings the main window forward once per mount', () => {
    sidebarWindow();
    const reveal = vi.fn();
    Reflect.set(window, 'api', { revealMainFromSidebar: reveal });
    const view = render(<Probe kind="dialog" onTarget={() => {}} />);
    expect(reveal).toHaveBeenCalledTimes(1);
    view.rerender(<Probe kind="dialog" onTarget={() => {}} />);
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  test('a menu reveals nothing', () => {
    sidebarWindow();
    const reveal = vi.fn();
    Reflect.set(window, 'api', { revealMainFromSidebar: reveal });
    render(<Probe kind="menu" onTarget={() => {}} />);
    expect(reveal).not.toHaveBeenCalled();
  });

  test('OverlayPortal puts its children in the body of the target', () => {
    render(
      <OverlayPortal kind="menu">
        <span>portaled</span>
      </OverlayPortal>,
    );
    expect(screen.getByText('portaled').parentNode).toBe(document.body);
  });
});
