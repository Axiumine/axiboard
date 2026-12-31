// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <Popover>, <Tooltip> and <Splitter> against the legacy code they take their
// geometry and behaviour from: dialogs.js showNewSessionPopover (now views/dialogs/new-session-popover.ts) (placement,
// mousedown outside), terminal-links.js createTooltip and sidebar-tips.js (now views/sidebar/tips.tsx)
// (placements), file-panel.js's resize handle (drag math, classes, page cursor).
// Run: npx vitest run src/renderer/ui/primitives
/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Popover, popoverPlacement } from './Popover';
import { Tooltip, anchorTooltipPlacement, pointerTooltipPlacement } from './Tooltip';
import { Splitter, dragSize } from './Splitter';
import { showNewSessionPopover } from '../views/dialogs/new-session-popover';
import { startSidebarTips } from '../views/sidebar/tips';
import { createRequire } from 'node:module';
import { first } from '../../../testing/must';
import { setInnerHtml } from '../../../testing/test-dom';
import { createTooltip } from '../../../shared/src/terminal-links';
import { unchecked } from '../../../testing/stand-in';
import { nth } from '../../../testing/nth';
import { wireShell } from '../app/wire/shell';

wireShell();

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const LEGACY = path.join(import.meta.dirname, '../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };
const read = (f: string) => fs.readFileSync(legacyOrClassic(LEGACY, f), 'utf8');

const VIEW = { innerWidth: 800, innerHeight: 600 };
const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON() {
      return this;
    },
  }) as DOMRect;

function layout(sizes: Record<string, [number, number]>) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: VIEW.innerWidth });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: VIEW.innerHeight });
  const size = (el: HTMLElement) => Object.entries(sizes).find(([cls]) => el.classList.contains(cls))?.[1];
  const proto = window.HTMLElement.prototype;
  Object.defineProperty(proto, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return size(this)?.[0] ?? 0;
    },
  });
  Object.defineProperty(proto, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return size(this)?.[1] ?? 0;
    },
  });
  proto.getBoundingClientRect = function (this: HTMLElement) {
    if (this.dataset.box) {
      const sides = this.dataset.box.split(',').map(Number);
      return rect(nth(sides, 0), nth(sides, 1), nth(sides, 2), nth(sides, 3));
    }
    const s = size(this);
    return s ? rect(parseFloat(this.style.left) || 0, parseFloat(this.style.top) || 0, s[0], s[1]) : rect(0, 0, 0, 0);
  };
}

const ANCHORS = ['10,10,80,20', '700,40,90,20', '100,560,80,20', '790,580,10,10', '-20,0,30,10'];

const roots: Root[] = [];
function render(el: ReturnType<typeof createElement>, host = document.body.appendChild(document.createElement('div'))) {
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(el));
  return root;
}

beforeEach(() => {
  document.body.innerHTML = '';
});
afterEach(() => {
  for (const r of roots.splice(0)) act(() => r.unmount());
  vi.useRealTimers();
});

describe('Popover', () => {
  test("popoverPlacement equals showNewSessionPopover's position()", () => {
    layout({ 'new-session-popover': [220, 150] });
    // dialogs.js is now views/dialogs/new-session-popover.ts (R16, equal to the legacy goldens).
    window.eval([read('session-config.js'), read('utils.js'), read('action-icons.js'), read('icons.js')].join('\n'));
    Reflect.set(window, 'api', { getHarnesses: () => new Promise(() => {}) });
    for (const box of ANCHORS) {
      const anchor = document.body.appendChild(document.createElement('button'));
      anchor.dataset.box = box;
      showNewSessionPopover(unchecked({ id: 'p' }), anchor);
      const legacy = first(document, '.new-session-popover');
      const mine = popoverPlacement(anchor.getBoundingClientRect(), { w: 220, h: 150 }, VIEW);
      expect([legacy.style.left, legacy.style.top], box).toEqual([`${mine.left}px`, `${mine.top}px`]);
      // The popover is a React portal since D2d: the next showNewSessionPopover unmounts it (removing it by hand
      // would leave React a node that is no longer in the body).
      anchor.remove();
    }
  });

  test('<Popover> places itself the same way and closes on a mousedown outside it and its anchor, from the next tick', () => {
    vi.useFakeTimers();
    layout({ 'new-session-popover': [220, 150] });
    const anchor = document.body.appendChild(document.createElement('button'));
    anchor.dataset.box = '100,560,80,20';
    const outside = document.body.appendChild(document.createElement('div'));
    const onClose = vi.fn();
    render(createElement(Popover, { anchor, className: 'new-session-popover', onClose }, createElement('button', { className: 'popover-option' }, 'Claude')));
    const pop = first(document, '.new-session-popover');
    expect(pop.parentElement).toBe(document.body);
    expect([pop.style.left, pop.style.top]).toEqual(['100px', '406px']);
    outside.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    first(pop, 'button').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    anchor.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onClose).not.toHaveBeenCalled();
    outside.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('Tooltip', () => {
  test('pointerTooltipPlacement equals terminal-links.js createTooltip', () => {
    layout({ 'terminal-link-tooltip': [160, 24] });
    window.eval(read('terminal-links.js'));
    const links = unchecked<{ createTooltip(c: Element): { show(e: unknown, t: string): void; hide(): void } }>(Reflect.get(window, 'TerminalFileLinks'));
    const container = document.body.appendChild(document.createElement('div'));
    const tip = links.createTooltip(container);
    for (const [clientX, clientY] of [
      [10, 10],
      [700, 300],
      [400, 590],
      [0, 0],
      [799, 599],
    ] as const) {
      tip.show({ clientX, clientY }, 'src/app.ts:12');
      const legacy = first(container, '.terminal-link-tooltip');
      const mine = pointerTooltipPlacement({ clientX, clientY }, { w: 160, h: 24 }, VIEW);
      expect([legacy.style.left, legacy.style.top], `${clientX},${clientY}`).toEqual([`${mine.left}px`, `${mine.top}px`]);
    }
    tip.hide();
    const host = document.body.appendChild(document.createElement('div'));
    render(createElement(Tooltip, { className: 'xterm-hover terminal-link-tooltip', at: { pointer: { clientX: 700, clientY: 590 } } }, 'src/app.ts:12'), host);
    const el = first(host, '[role="tooltip"]');
    const mine = pointerTooltipPlacement({ clientX: 700, clientY: 590 }, { w: 160, h: 24 }, VIEW);
    expect([el.className, el.textContent, el.style.left, el.style.top]).toEqual(['xterm-hover terminal-link-tooltip', 'src/app.ts:12', `${mine.left}px`, `${mine.top}px`]);
  });

  test('createTooltip shows nothing in a document that has no window', () => {
    const doc = document.implementation.createHTMLDocument('adrift');
    const container = doc.body.appendChild(doc.createElement('div'));
    const tip = createTooltip<HTMLElement>(container);
    tip.show({ clientX: 1, clientY: 1 }, 'src/app.ts:12');
    expect(doc.querySelector('.terminal-link-tooltip')).toBeNull();
  });

  test('anchorTooltipPlacement equals sidebar-tips.js place()', () => {
    vi.useFakeTimers();
    layout({ 'sidebar-tip': [120, 30] });
    const tabs = ['10,0,30,30', '400,0,30,30', '780,5,20,30', '0,50,4,4'].map((box, i) => `<button class="sidebar-tab" data-tip="Tab ${i}" data-box="${box}"></button>`).join('');
    setInnerHtml(document.body, `<div id="sidebar-tabs">${tabs}</div>`);
    window.eval([read('session-config.js'), read('utils.js'), read('action-icons.js'), read('icons.js')].join('\n'));
    // sidebar-tips.js is views/sidebar/tips.tsx since R21: what the script did as it ran.
    act(() => {
      startSidebarTips();
    });
    for (const tab of document.querySelectorAll<HTMLElement>('.sidebar-tab')) {
      tab.dispatchEvent(new window.MouseEvent('mouseenter'));
      vi.advanceTimersByTime(400);
      const legacy = first(document, '.sidebar-tip');
      const mine = anchorTooltipPlacement(tab.getBoundingClientRect(), 120, VIEW);
      expect([legacy.style.left, legacy.style.top], tab.dataset.box).toEqual([`${mine.left}px`, `${mine.top}px`]);
    }
  });
});

describe('Splitter', () => {
  test('dragSize: the file panel grows as the pointer goes left, never under its minimum', () => {
    expect(dragSize({ size: 300, x: 500 }, 450, { min: 200 })).toBe(350);
    expect(dragSize({ size: 300, x: 500 }, 700, { min: 200 })).toBe(200);
    expect(dragSize({ size: 300, x: 500 }, 550, { min: 200, edge: 'start' })).toBe(350);
  });

  test('<Splitter>: classes, the page cursor and the sizes of a drag', () => {
    const sizes: number[] = [];
    const ends: number[] = [];
    render(createElement(Splitter, { className: 'file-panel-resize-handle', min: 200, startSize: () => 300, onResize: (s: number) => sizes.push(s), onResizeEnd: (s: number) => ends.push(s) }));
    const handle = first(document, '.file-panel-resize-handle');
    const down = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 500 });
    act(() => {
      handle.dispatchEvent(down);
    });
    expect([down.defaultPrevented, handle.className, document.body.style.cursor, document.body.style.userSelect]).toEqual([true, 'file-panel-resize-handle dragging', 'col-resize', 'none']);
    act(() => {
      document.dispatchEvent(new window.MouseEvent('mousemove', { clientX: 420 }));
    });
    act(() => {
      document.dispatchEvent(new window.MouseEvent('mousemove', { clientX: 900 }));
    });
    act(() => {
      document.dispatchEvent(new window.MouseEvent('mouseup', {}));
    });
    expect(sizes).toEqual([380, 200]);
    expect(ends).toEqual([200]);
    expect([handle.className, document.body.style.cursor, document.body.style.userSelect]).toEqual(['file-panel-resize-handle', '', '']);
    act(() => {
      document.dispatchEvent(new window.MouseEvent('mousemove', { clientX: 100 }));
    });
    expect(sizes).toHaveLength(2);
  });
});
