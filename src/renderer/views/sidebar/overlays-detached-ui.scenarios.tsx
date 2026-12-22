// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of overlays-detached-ui.test.tsx (the bridge as it is, patches
// and all) and overlays-unpatched.test.tsx (a bridge without the patches, as
// after R21b part 2): the ui/ menus and dialogs built outside React, the
// editor's menu and the page's questions, with the sidebar detached. A menu
// opens in the body of the window the user last pressed in (placeOverlay) and
// hears both windows; a dialog stays in the main window and brings it forward
// once; confirm/alert ask over that window; the lookups of owner-document.tsx
// find the sidebar's elements in its window; a listener kept on this window
// does not hear the sidebar's.
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { SidebarBridge } from './two-windows';
import { byIdInPage, listenOnBothWindows, listenOnThisWindow, queryAllInPage, queryInPage, sidebarDocument } from './owner-document';
import { alertOnTarget, appendToPageBody, confirmOnTarget, placeOverlay } from '../../ui/overlay-target';
import { closeContextMenu, showContextMenu } from '../../ui/context-menu';
import { closeEditorMenu, showEditorMenu } from '../../editor/menu';
import { confirmDestructive, openFormDialog } from '../../ui/form-dialog';
import { showPromptDialog } from '../../ui/prompt-dialog';
import { PromptDialog } from '../../ui/PromptDialog';
import { callsOf, first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

/**
 * A bridge with the API owner-document.tsx and overlay-target.ts read, and none
 * of two-windows.ts's patches: what the page has once they go.
 */
export function unpatchedBridge(win: Window): SidebarBridge {
  let other: Window | null = null;
  let lastIn: 'main' | 'child' = 'main';
  const watchers = new Set<() => void>();
  const notify = () => { for (const watcher of [...watchers]) watcher(); };
  const seenMain = () => { lastIn = 'main'; };
  const seenChild = () => { lastIn = 'child'; };
  const TYPES = ['pointerdown', 'keydown', 'contextmenu'];
  for (const type of TYPES) win.addEventListener(type, seenMain, true);
  return {
    window: () => other,
    openWindow: () => null,
    attach(next) { other = next; for (const type of TYPES) next.addEventListener(type, seenChild, true); notify(); },
    detach() {
      if (!other) return;
      for (const type of TYPES) other.removeEventListener(type, seenChild, { capture: true });
      other = null;
      lastIn = 'main';
      notify();
    },
    activeWindow: () => (other && lastIn === 'child' ? other : null),
    justUsed: () => false,
    bringTo() {},
    subscribe(listener) { watchers.add(listener); return () => { watchers.delete(listener); }; },
  };
}

export function overlayUiCases(makeBridge: (win: Window) => SidebarBridge): void {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

  const page = unchecked<Record<string, unknown>>(window);
  let bridge: SidebarBridge;
  let child: Window;
  const reveals: unknown[] = [];

  beforeAll(() => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    child = unchecked<Window>(frame.contentWindow);
    bridge = makeBridge(window);
    page.sidebarBridge = bridge;
    page.api = { revealMainFromSidebar: (...args: unknown[]) => { reveals.push(args); return Promise.resolve(); } };
  });

  afterEach(() => {
    closeContextMenu();
    closeEditorMenu();
    bridge.detach();
    reveals.length = 0;
    vi.useRealTimers();
    for (const body of [document.body, child.document.body]) {
      for (const el of Array.from(body.querySelectorAll('.ctx-menu, .add-project-overlay, .ax-test'))) el.remove();
    }
  });

  function pressIn(win: Window): void {
    win.dispatchEvent(new (unchecked<typeof globalThis>(win)).MouseEvent('pointerdown'));
  }

  function key(win: Window, name: string): void {
    win.document.dispatchEvent(new (unchecked<typeof globalThis>(win)).KeyboardEvent('keydown', { key: name, bubbles: true }));
  }

  /** Where `selector` is: 'child', 'main' or null (the bodies' own queries). */
  function whereIs(selector: string): 'child' | 'main' | null {
    if (child.document.body.querySelector(selector)) return 'child';
    if (document.body.querySelector(selector)) return 'main';
    return null;
  }

  describe('menus built outside React', () => {
    test('the context menu (ui/context-menu.ts) and its submenu open in the sidebar window; Escape there closes them', () => {
      vi.useFakeTimers();
      bridge.attach(child);
      pressIn(child);
      showContextMenu([{ label: 'More', submenu: [{ label: 'Inner' }] }], { x: 5, y: 5 });
      expect(whereIs('.ctx-menu')).toBe('child');
      expect(document.body.querySelector('.ctx-menu')).toBeNull();
      first(child.document, '.ctx-item').click();
      expect(child.document.querySelectorAll('.ctx-menu').length).toBe(2);
      vi.runAllTimers();
      key(child, 'Escape');
      expect(whereIs('.ctx-menu')).toBeNull();
    });

    test('the context menu opens in the main body when the last press was there', () => {
      vi.useFakeTimers();
      bridge.attach(child);
      pressIn(window);
      showContextMenu([{ label: 'Open' }], { x: 5, y: 5 });
      expect(whereIs('.ctx-menu')).toBe('main');
      vi.runAllTimers();
      key(window, 'Escape');
      expect(whereIs('.ctx-menu')).toBeNull();
    });

    test("the editor's menu (editor/menu.ts) opens in the sidebar window and a press outside it there closes it", () => {
      vi.useFakeTimers();
      bridge.attach(child);
      pressIn(child);
      const closed = vi.fn();
      showEditorMenu([{ label: 'Format', run: vi.fn() }], { x: 5, y: 5 }, { onClose: closed });
      expect(whereIs('.cm-editor-menu')).toBe('child');
      vi.runAllTimers();
      child.document.body.dispatchEvent(new (unchecked<typeof globalThis>(child)).MouseEvent('pointerdown', { bubbles: true }));
      expect(whereIs('.cm-editor-menu')).toBeNull();
      expect(closed).toHaveBeenCalledTimes(1);
    });
  });

  describe('dialogs built outside React', () => {
    test('a form dialog (ui/form-dialog.ts) stays in the main window, brings it forward once, and Escape in the sidebar window cancels it', () => {
      bridge.attach(child);
      pressIn(child);
      const cancelled = vi.fn();
      openFormDialog({ title: 'Rename', bodyHtml: '<input>', onCancel: cancelled });
      expect(whereIs('.gg-dialog-overlay')).toBe('main');
      expect(reveals).toEqual([[true]]);
      key(child, 'Escape');
      expect(whereIs('.gg-dialog-overlay')).toBeNull();
      expect(cancelled).toHaveBeenCalledTimes(1);
    });

    test('confirmDestructive and the prompt dialog: main window, one reveal, Escape heard in the sidebar window', async () => {
      bridge.attach(child);
      pressIn(child);
      const asked = confirmDestructive('Delete it?');
      expect(whereIs('.gg-confirm-overlay')).toBe('main');
      key(child, 'Escape');
      await expect(asked).resolves.toBe(false);
      pressIn(child);
      const prompted = showPromptDialog({ title: 'Name', label: 'Name' });
      expect(whereIs('.ws-prompt')).toBe('main');
      key(child, 'Escape');
      await expect(prompted).resolves.toBeNull();
      expect(reveals).toEqual([[true], [true]]);
    });

    test('attached, a form dialog reveals nothing', () => {
      openFormDialog({ title: 'Rename', bodyHtml: '<input>' });
      expect(whereIs('.gg-dialog-overlay')).toBe('main');
      expect(reveals).toEqual([]);
      key(window, 'Escape');
      expect(whereIs('.gg-dialog-overlay')).toBeNull();
    });

    test('<PromptDialog> hears Escape in the sidebar window and unmounts cleanly', () => {
      bridge.attach(child);
      pressIn(child);
      const onResult = vi.fn();
      const host = document.createElement('div');
      const root = createRoot(host);
      act(() => root.render(createElement(PromptDialog, { title: 'Name', onResult })));
      expect(whereIs('.ws-prompt')).toBe('main');
      act(() => key(child, 'Escape'));
      expect(onResult).toHaveBeenCalledWith(null);
      expect(() => act(() => root.unmount())).not.toThrow();
      expect(whereIs('.ws-prompt')).toBeNull();
    });
  });

  describe('placeOverlay and appendToPageBody', () => {
    test('a menu goes to the sidebar window marked; a dialog to main with one reveal; a plain node to main with none', () => {
      bridge.attach(child);
      pressIn(child);
      const menu = document.createElement('div');
      menu.className = 'ctx-menu ax-test';
      placeOverlay(menu);
      expect(menu.ownerDocument).toBe(child.document);
      expect(menu.hasAttribute('data-react-owned')).toBe(true);
      const dialog = document.createElement('div');
      dialog.className = 'demo-overlay ax-test';
      placeOverlay(dialog);
      expect(dialog.parentNode).toBe(document.body);
      expect(reveals).toEqual([[true]]);
      const plain = document.createElement('div');
      plain.className = 'ax-test';
      appendToPageBody(plain);
      expect(plain.parentNode).toBe(document.body);
      expect(reveals).toEqual([[true]]);
    });
  });

  describe('questions and lookups', () => {
    test('confirm and alert ask over the sidebar window while the user is in it, else over this one', () => {
      bridge.attach(child);
      const childConfirm = vi.fn(() => true);
      const childAlert = vi.fn();
      const mainConfirm = vi.fn(() => false);
      const mainAlert = vi.fn();
      Object.assign(child, { confirm: childConfirm, alert: childAlert });
      const saved = { confirm: window.confirm, alert: window.alert };
      // The page's own functions (the bridge's patch would route these too: these are not routed by it).
      Object.assign(window, { confirm: mainConfirm, alert: mainAlert });
      try {
        pressIn(child);
        expect(confirmOnTarget('Sure?')).toBe(true);
        alertOnTarget('Failed');
        expect([callsOf(childConfirm), callsOf(childAlert)]).toEqual([[['Sure?']], [['Failed']]]);
        pressIn(window);
        expect(confirmOnTarget('Sure?')).toBe(false);
        alertOnTarget('Failed');
        expect([callsOf(mainConfirm), callsOf(mainAlert)]).toEqual([[['Sure?']], [['Failed']]]);
      } finally {
        Object.assign(window, saved);
      }
    });

    test("the lookups find the sidebar's elements in its window, this page's first", () => {
      const there = child.document.createElement('div');
      there.id = 'proj-drawer-demo';
      there.className = 'session-item ax-test';
      child.document.body.appendChild(there);
      const here = document.createElement('div');
      here.className = 'session-item ax-test';
      document.body.appendChild(here);
      expect(byIdInPage('proj-drawer-demo')).toBeNull();
      expect(sidebarDocument()).toBe(document);
      bridge.attach(child);
      expect(byIdInPage('proj-drawer-demo')).toBe(there);
      expect(sidebarDocument()).toBe(child.document);
      expect(queryInPage('.session-item')).toBe(here);
      expect(queryAllInPage('.session-item')).toEqual([here, there]);
      here.remove();
      there.remove();
    });
  });

  describe('listeners', () => {
    test('listenOnBothWindows hears the sidebar window; listenOnThisWindow does not; both stop', () => {
      bridge.attach(child);
      const both = vi.fn();
      const mine = vi.fn();
      const stopBoth = listenOnBothWindows('document', 'keydown', both);
      const stopMine = listenOnThisWindow('document', 'keydown', mine);
      key(child, 'a');
      key(window, 'b');
      expect([callsOf(both).length, callsOf(mine).length]).toEqual([2, 1]);
      stopBoth();
      stopMine();
      key(child, 'a');
      key(window, 'b');
      expect([callsOf(both).length, callsOf(mine).length]).toEqual([2, 1]);
    });
  });
}
