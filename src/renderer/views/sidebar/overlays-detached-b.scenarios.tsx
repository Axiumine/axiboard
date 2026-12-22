// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases of overlays-detached-b.test.tsx (the bridge as it is, patches and
// all) and overlays-detached-b-unpatched.test.tsx (a bridge without the
// patches, as after R21b part 2), for the views converted in R21b (b): the task
// popover (a menu placed by placeOverlay, dismissed by a press in either window,
// once across both) and the React dialogs that portal through OverlayPortal
// (they stay in the main window, bring it forward once, and hear Escape in the
// sidebar window).
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { SidebarBridge } from './two-windows';
import { closeTaskPopover, showTaskPopover } from '../task-runner/task-runner';
import { ConfirmDialog } from '../actions/run/ConfirmDialog';
import { unchecked } from '../../../../testing/stand-in';

export function overlayBCases(makeBridge: (win: Window) => SidebarBridge): void {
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
    // task-runner.ts reads the open popover by its bare page-global name (installTaskRunner defines it).
    Object.defineProperty(window, 'openTaskPopover', { value: null, writable: true, configurable: true });
    page.api = { revealMainFromSidebar: (...args: unknown[]) => { reveals.push(args); return Promise.resolve(); } };
  });

  afterEach(() => {
    closeTaskPopover();
    bridge.detach();
    reveals.length = 0;
    vi.useRealTimers();
    for (const body of [document.body, child.document.body]) {
      for (const el of Array.from(body.querySelectorAll('.task-popover, .add-project-overlay, .ax-test'))) el.remove();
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

  function anchorIn(doc: Document): HTMLElement {
    const button = doc.createElement('button');
    button.className = 'ax-test';
    doc.body.appendChild(button);
    return button;
  }

  describe('the task popover (views/task-runner)', () => {
    const project = { projectPath: '/demo/alpha', tasks: [] };

    test('it opens in the sidebar window marked, and a press there dismisses it (the listener is heard in both windows)', () => {
      vi.useFakeTimers();
      bridge.attach(child);
      pressIn(child);
      act(() => { showTaskPopover(project, anchorIn(child.document)); });
      expect(whereIs('.task-popover')).toBe('child');
      expect(child.document.body.querySelector('.task-popover')?.hasAttribute('data-react-owned')).toBe(true);
      act(() => { vi.runAllTimers(); });
      act(() => { child.document.body.dispatchEvent(new (unchecked<typeof globalThis>(child)).MouseEvent('pointerdown', { bubbles: true })); });
      expect(whereIs('.task-popover')).toBeNull();
    });

    test('with the last press in the main window it opens in the main body, and a press in the sidebar window still dismisses it', () => {
      vi.useFakeTimers();
      bridge.attach(child);
      pressIn(window);
      act(() => { showTaskPopover(project, anchorIn(document)); });
      expect(whereIs('.task-popover')).toBe('main');
      act(() => { vi.runAllTimers(); });
      act(() => { child.document.body.dispatchEvent(new (unchecked<typeof globalThis>(child)).MouseEvent('pointerdown', { bubbles: true })); });
      expect(whereIs('.task-popover')).toBeNull();
    });
  });

  describe('React dialogs through OverlayPortal', () => {
    test('the Actions confirmation stays in main, reveals main once, hears Escape in the sidebar window, and unmounts cleanly', () => {
      bridge.attach(child);
      pressIn(child);
      const onCancel = vi.fn();
      const root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(ConfirmDialog, { title: 'Cancel run', primaryLabel: 'Cancel run', onSubmit: vi.fn().mockResolvedValue(undefined), onCancel, children: 'Sure?' })));
      expect(whereIs('.gg-dialog-overlay')).toBe('main');
      expect(document.body.querySelector('.gg-dialog-overlay')?.hasAttribute('data-react-owned')).toBe(true);
      expect(reveals).toEqual([[true]]);
      act(() => key(child, 'Escape'));
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(() => act(() => root.unmount())).not.toThrow();
      expect(whereIs('.gg-dialog-overlay')).toBeNull();
    });

    test('attached, it reveals nothing and hears Escape in the main window', () => {
      const onCancel = vi.fn();
      const root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(ConfirmDialog, { title: 'Cancel run', primaryLabel: 'Cancel run', onSubmit: vi.fn().mockResolvedValue(undefined), onCancel, children: 'Sure?' })));
      expect(whereIs('.gg-dialog-overlay')).toBe('main');
      expect(reveals).toEqual([]);
      act(() => key(window, 'Escape'));
      expect(onCancel).toHaveBeenCalledTimes(1);
      act(() => root.unmount());
    });
  });
}
