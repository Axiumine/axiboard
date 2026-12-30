// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// React overlays whose class the sidebar bridge routes (ctx-menu, *-popover),
// with the sidebar detached (R21): each opens in the body of the window the
// user last pressed in (ui/overlay-target.ts), carries data-react-owned so
// two-windows.ts leaves it where React put it, and unmounts cleanly from that
// document (no NotFoundError). Attached, or with the last press in the main
// window, they open in the main body as before.
// Run: npx vitest run src/renderer/views/sidebar/overlays-detached
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createSidebarBridge } from './two-windows';
import type { SidebarBridge } from './two-windows';
import { showNewSessionPopover } from '../dialogs/new-session-popover';
import { openCheckMenu, closeCheckMenu } from '../pull-requests/check-menu';
import { openPrSidePicker, closeOpenSidePicker } from '../pull-requests/side-picker';
import { ContextMenu } from '../../ui/ContextMenu';
import { Popover } from '../../ui/Popover';
import { callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { wireShell } from '../../app/wire/shell';

wireShell();

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const page = unchecked<Record<string, unknown>>(window);
let bridge: SidebarBridge;
let child: Window;

beforeAll(() => {
  // The sidebar's window: a frame of this page (same origin, so React can put nodes in its document).
  const frame = document.createElement('iframe');
  document.body.appendChild(frame);
  child = unchecked<Window>(frame.contentWindow);
  bridge = createSidebarBridge(window);
  page.sidebarBridge = bridge;
  page.api = { getHarnesses: () => Promise.resolve([]) };
  page.ICONS = { terminal: () => '<svg></svg>', claude: () => '<svg></svg>' };
});

afterEach(() => {
  bridge.detach();
  for (const body of [document.body, child.document.body]) {
    for (const el of Array.from(body.querySelectorAll('[data-react-owned]'))) el.remove();
  }
});

/** The user presses in the sidebar's window (or in the main one). */
function pressIn(win: Window): void {
  win.dispatchEvent(new (unchecked<typeof globalThis>(win).MouseEvent)('pointerdown'));
}

function detachedAndPressedThere(): void {
  bridge.attach(child);
  pressIn(child);
}

/** Where `selector` is now: 'child', 'main', or null (the bodies' own queries, not the bridge's). */
function whereIs(selector: string): 'child' | 'main' | null {
  if (child.document.body.querySelector(selector)) return 'child';
  if (document.body.querySelector(selector)) return 'main';
  return null;
}

function anchorIn(doc: Document): HTMLButtonElement {
  const button = doc.createElement('button');
  doc.body.appendChild(button);
  return button;
}

const kinds: [string, string, (anchor: HTMLElement) => () => void][] = [
  [
    'the New session popover',
    '.new-session-popover',
    (anchor) => {
      act(() => {
        showNewSessionPopover({ projectPath: '/demo/alpha' }, anchor);
      });
      // A click outside, in the window it is in, closes it (its listener is on document, heard in both windows).
      return () =>
        act(() => {
          vi.runAllTimers();
          const doc = child.document.body.querySelector('.new-session-popover') ? child.document : document;
          doc.body.dispatchEvent(new (unchecked<typeof globalThis>(doc.defaultView).MouseEvent)('mousedown', { bubbles: true }));
        });
    },
  ],
  [
    'a Pull Requests check menu',
    '.pr-filter-menu',
    (anchor) => {
      act(() => {
        openCheckMenu(anchor, 'pr-test-menu', createElement('span', null, 'Labels'));
      });
      return () => act(() => closeCheckMenu());
    },
  ],
  [
    'the Pull Requests side picker',
    '.pr-side-menu',
    (anchor) => {
      act(() => {
        openPrSidePicker({ side: 'labels', anchor, current: new Map(), read: () => Promise.resolve({ ok: true, items: [] }), onClose: () => {} });
      });
      return () =>
        act(() => {
          closeOpenSidePicker();
        });
    },
  ],
  [
    'the context menu (ui/ContextMenu)',
    '.ctx-menu',
    () => {
      const root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(ContextMenu, { items: [{ label: 'Open' }], position: { x: 10, y: 10 }, onClose: () => {} })));
      return () => act(() => root.unmount());
    },
  ],
  [
    'a popover (ui/Popover)',
    '.task-popover',
    (anchor) => {
      const root = createRoot(document.createElement('div'));
      act(() => root.render(createElement(Popover, { anchor, className: 'task-popover', onClose: () => {} }, 'Tasks')));
      return () => act(() => root.unmount());
    },
  ],
];

describe.each(kinds)('%s', (_name, selector, open) => {
  test('detached, last press in the sidebar window: it opens there, marked, and goes cleanly', () => {
    vi.useFakeTimers();
    detachedAndPressedThere();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const close = open(anchorIn(child.document));
    expect(whereIs(selector)).toBe('child');
    expect(child.document.body.querySelector(selector)?.closest('[data-react-owned]')).not.toBeNull();
    expect(() => close()).not.toThrow();
    expect(whereIs(selector)).toBeNull();
    expect(callsOf(errors).filter((call) => /NotFoundError|not a child/.test(String(call[0])))).toEqual([]);
    errors.mockRestore();
    vi.useRealTimers();
  });

  test('detached, last press in the main window: it opens in the main body', () => {
    vi.useFakeTimers();
    bridge.attach(child);
    pressIn(window);
    const close = open(anchorIn(document));
    expect(whereIs(selector)).toBe('main');
    expect(() => close()).not.toThrow();
    expect(whereIs(selector)).toBeNull();
    vi.useRealTimers();
  });
});
