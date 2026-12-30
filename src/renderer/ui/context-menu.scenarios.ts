// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu scenarios of the RF2 goldens (testing/golden/rf2/__goldens__/ctx-*.json):
// the same items and interactions, run against the legacy menu builder (while
// projects-view.js had it), the typed twin ui/context-menu.ts and the React
// <ContextMenu>. jsdom lays nothing out, so menus, rows and anchors get fixed boxes.
/// <reference types="node" />
import path from 'node:path';
import { vi } from 'vitest';
import type { MenuEntry, MenuPosition } from './menu-model';
import { golden } from '../../../testing/golden-api';
import { must } from '../../../testing/must';
import { nth } from '../../../testing/nth';

export { golden };

export const GOLDENS = path.join(import.meta.dirname, '../../../testing/golden/rf2/__goldens__');

export interface MenuApi {
  showContextMenu(items: readonly MenuEntry[], position?: MenuPosition | null): HTMLElement;
  closeContextMenu(): void;
  open(): HTMLElement | null;
  /** Runs an interaction (React: inside act()). */
  act?(fn: () => void): void;
  /** Advances the fake clock (React: inside act()). */
  tick?(ms: number): void;
  /** Registers a popover a menu closes (ui/context-menu's closeOnMenu); without it the scenario puts the legacy globals on window. */
  closeOnMenu?(close: () => void): () => void;
}

// --- A window with sizes: jsdom lays nothing out, so menus and anchors get fixed boxes ---

const SIZES = { menuW: 180, menuH: 120, subW: 160, subH: 90 };

function fixedRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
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
  };
}

/** A menu row sits under its menu's top, one row after another. */
function rowRect(row: HTMLElement): DOMRect {
  const menu = must(row.closest<HTMLElement>('.ctx-menu'));
  const index = [...menu.children].indexOf(row);
  const left = parseFloat(menu.style.left) || 0;
  const top = (parseFloat(menu.style.top) || 0) + 4 + index * 24;
  return fixedRect(left, top, SIZES.menuW, 24);
}

/** The box of a menu or of a submenu, in this size for each; nothing else has one. */
function menuSize(el: HTMLElement, submenu: number, menu: number): number {
  if (el.classList.contains('ctx-submenu')) return submenu;
  return el.classList.contains('ctx-menu') ? menu : 0;
}

export function installLayout(view: { innerWidth: number; innerHeight: number } = { innerWidth: 800, innerHeight: 600 }) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: view.innerWidth });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: view.innerHeight });
  const proto = window.HTMLElement.prototype;
  Object.defineProperty(proto, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return menuSize(this, SIZES.subW, SIZES.menuW);
    },
  });
  Object.defineProperty(proto, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return menuSize(this, SIZES.subH, SIZES.menuH);
    },
  });
  const rect = Reflect.get(proto, 'getBoundingClientRect'); // the one there was, called on the element below
  proto.getBoundingClientRect = function (this: HTMLElement) {
    const box = this.dataset.box;
    if (box) {
      const sides = box.split(',').map(Number);
      return fixedRect(nth(sides, 0), nth(sides, 1), nth(sides, 2), nth(sides, 3));
    }
    if (this.classList.contains('ctx-item')) return rowRect(this);
    return rect.call(this);
  };
}

const ICON = '<svg width="14" height="14" data-icon="demo"></svg>';

export const calls: string[] = [];
const record = (name: string) => () => {
  calls.push(name);
};

/** The demo items: every kind of row, falsy entries, a submenu with its own submenu. */
export function demoItems(): MenuEntry[] {
  return [
    { head: 'Session <one>' },
    { label: 'Open', icon: ICON, onClick: record('open') },
    { label: 'Rename…', hint: '⌘R & co', onClick: record('rename') },
    null,
    false,
    { label: 'Open in a window', icon: ICON, side: { icon: ICON, title: 'In a window of its own', onClick: record('side') }, onClick: record('row-with-side') },
    { label: 'Pinned side', side: { icon: ICON, title: 'Always', always: true, onClick: record('side-always') }, onClick: record('pinned') },
    { label: 'Disabled with side', disabled: true, side: { icon: ICON, title: 'Hidden' }, onClick: record('disabled') },
    { sep: true },
    {
      label: 'Move to',
      icon: ICON,
      submenu: [
        { label: 'Project <A>', onClick: record('move-a') },
        { label: 'Deeper', submenu: [{ label: 'Leaf', onClick: record('leaf') }] },
        { label: 'Gone', disabled: true },
      ],
    },
    { label: 'Configure…', muted: true, onClick: record('configure') },
    { label: 'Delete', danger: true, onClick: record('delete') },
  ];
}

function snap(api: MenuApi, note: string) {
  return {
    note,
    html: golden.normalizeHtml(document.body, { inner: true, ignoreAttrs: ['data-react-owned'] }),
    open: api.open() ? must(api.open()).className : null,
    calls: calls.splice(0),
  };
}

let current: MenuApi | null = null;

/** The class of an event of this type, of the page. */
function eventClass(type: string): typeof MouseEvent | typeof KeyboardEvent {
  const view: { PointerEvent?: typeof MouseEvent } = window; // jsdom has no PointerEvent in every version
  if (type.startsWith('pointer')) return view.PointerEvent ?? window.MouseEvent;
  return type === 'keydown' ? window.KeyboardEvent : window.MouseEvent;
}

function dispatch(el: Element | Document | null, type: string, init: Record<string, unknown> = {}) {
  if (!el) throw new Error(`no element for ${type}`);
  const Ctor = eventClass(type);
  el.dispatchEvent(new Ctor(type, { bubbles: type !== 'mouseenter', cancelable: true, ...init }));
}

/** An interaction: a pointer entering a row is mouseenter (what the DOM builder hears) and mouseover (what React hears). */
function fire(el: Element | Document | null, type: string, init: Record<string, unknown> = {}) {
  const run = () => {
    if (type === 'mouseenter') {
      dispatch(el, 'mouseenter');
      dispatch(el, 'mouseover', { relatedTarget: null });
      return;
    }
    dispatch(el, type, init);
  };
  if (current?.act) current.act(run);
  else run();
}

function advance(ms: number) {
  if (current?.tick) current.tick(ms);
  else vi.advanceTimersByTime(ms);
}

const row = (label: string, inMenu = 'body') => [...document.querySelectorAll(`${inMenu} .ctx-item`)].find((r) => r.querySelector('.ctx-label')?.textContent === label) || null;

/** Run a scenario against an implementation. */
export function runScenario(name: string, api: MenuApi): unknown[] {
  current = api;
  calls.length = 0;
  try {
    return must(SCENARIOS[name])(api);
  } finally {
    current = null;
  }
}

/** The scenarios: each returns the list of snapshots the golden holds. */
export const SCENARIOS: Record<string, (api: MenuApi) => unknown[]> = {
  'ctx-render-point': (api) => {
    api.showContextMenu(demoItems(), { x: 100, y: 50 });
    return [snap(api, 'at 100,50')];
  },
  'ctx-placement': (api) => {
    const out: unknown[] = [];
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const cases: [string, MenuPosition | null | undefined, string?][] = [
      ['no position', undefined],
      ['null position', null],
      ['right edge', { x: 760, y: 40 }],
      ['bottom edge', { x: 40, y: 560 }],
      ['corner', { x: 790, y: 590 }],
      ['anchor below', { anchor }, '30,40,100,20'],
      ['anchor near the bottom flips above', { anchor }, '30,520,100,20'],
      ['anchor at the top with no room', { anchor }, '700,10,90,570'],
      ['x only', { x: 12 }],
    ];
    for (const [note, position, box] of cases) {
      if (box) anchor.dataset.box = box;
      const menu = api.showContextMenu([{ label: note }], position);
      out.push({ note, left: menu.style.left, top: menu.style.top, count: document.querySelectorAll('.ctx-menu').length });
    }
    api.closeContextMenu();
    anchor.remove();
    out.push(snap(api, 'closed'));
    return out;
  },
  'ctx-clicks': (api) => {
    const out: unknown[] = [];
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    fire(row('Disabled with side'), 'click');
    out.push(snap(api, 'disabled row: nothing'));
    fire(row('Open'), 'click');
    out.push(snap(api, 'item click closes and runs'));
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    fire(must(row('Open in a window')).querySelector('.ctx-side'), 'click');
    out.push(snap(api, 'side action closes and runs its own'));
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    fire(row('Pinned side'), 'click');
    out.push(snap(api, 'row of an always side'));
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    fire(document.querySelector('.ctx-head'), 'click');
    fire(document.querySelector('.ctx-sep'), 'click');
    out.push(snap(api, 'head and separator do nothing'));
    api.closeContextMenu();
    api.closeContextMenu();
    out.push(snap(api, 'closed twice'));
    return out;
  },
  'ctx-submenu': (api) => {
    const out: unknown[] = [];
    api.showContextMenu(demoItems(), { x: 600, y: 300 });
    fire(row('Move to'), 'mouseenter');
    out.push(snap(api, 'hover opens the submenu (at the left: no room at the right)'));
    fire(row('Move to'), 'mouseenter');
    fire(row('Move to'), 'click');
    out.push(snap(api, 'hover and click again: still one'));
    fire(row('Deeper', '.ctx-submenu'), 'mouseenter');
    out.push(snap(api, 'nested submenu'));
    fire(row('Project <A>', '.ctx-submenu'), 'mouseenter');
    out.push(snap(api, 'a plain row of the submenu closes the nested one'));
    fire(row('Open'), 'mouseenter');
    out.push(snap(api, 'a plain row of the menu closes the submenu'));
    fire(row('Move to'), 'click');
    out.push({ ...snap(api, 'click opens it again; Leaf is not there until Deeper opens'), leaf: !!row('Leaf') });
    fire(row('Deeper', '.ctx-submenu'), 'click');
    fire(row('Leaf'), 'click');
    out.push(snap(api, 'a leaf click closes everything'));
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    fire(row('Move to'), 'mouseenter');
    out.push(snap(api, 'at the right when there is room'));
    api.closeContextMenu();
    out.push(snap(api, 'close removes the submenus'));
    return out;
  },
  'ctx-dismiss': (api) => {
    const out: unknown[] = [];
    const outside = document.createElement('div');
    outside.id = 'outside';
    document.body.appendChild(outside);
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    fire(document, 'keydown', { key: 'Escape' });
    fire(outside, 'pointerdown');
    out.push(snap(api, 'before the timer: keys and pointers are not heard'));
    advance(1);
    fire(document.body, 'keydown', { key: 'Enter' });
    fire(document.querySelector('.ctx-menu .ctx-label'), 'pointerdown');
    out.push(snap(api, 'Enter and a pointerdown inside keep it'));
    fire(row('Move to'), 'mouseenter');
    fire(document.querySelector('.ctx-submenu .ctx-item'), 'pointerdown');
    out.push(snap(api, 'a pointerdown in the submenu keeps it'));
    fire(outside, 'pointerdown');
    out.push(snap(api, 'a pointerdown outside closes it'));
    api.showContextMenu(demoItems(), { x: 10, y: 10 });
    advance(1);
    let stopped = false;
    const after = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stopped = true;
    };
    document.body.addEventListener('keydown', after);
    fire(document.body, 'keydown', { key: 'Escape' });
    document.body.removeEventListener('keydown', after);
    out.push({ ...snap(api, 'Escape closes it and stops the key'), reachedBody: stopped });
    fire(outside, 'pointerdown');
    out.push(snap(api, 'listeners gone after closing'));
    outside.remove();
    return out;
  },
  'ctx-replace-and-popovers': (api) => {
    const out: unknown[] = [];
    let unregister = (): void => {
      Reflect.deleteProperty(window, 'closeProjectPopover');
      Reflect.deleteProperty(window, 'closeTaskPopover');
    };
    if (api.closeOnMenu) {
      const stops = [api.closeOnMenu(record('closeProjectPopover')), api.closeOnMenu(record('closeTaskPopover'))];
      unregister = () => {
        for (const stop of stops) stop();
      };
    } else {
      Reflect.set(window, 'closeProjectPopover', record('closeProjectPopover'));
      Reflect.set(window, 'closeTaskPopover', record('closeTaskPopover'));
    }
    api.showContextMenu([{ label: 'First' }], { x: 10, y: 10 });
    const second = api.showContextMenu([{ label: 'Second' }], { x: 30, y: 30 });
    out.push({ ...snap(api, 'a second menu replaces the first and closes the popovers'), returned: second === api.open() });
    unregister();
    api.showContextMenu([{ label: 'Third', onClick: record('third') }], { x: 30, y: 30 });
    out.push(snap(api, 'without popover functions'));
    second.remove();
    out.push(snap(api, 'remove() of an old menu'));
    must(api.open()).remove();
    out.push(snap(api, 'remove() of the open one keeps openCtxMenu'));
    api.closeContextMenu();
    out.push(snap(api, 'closed'));
    return out;
  },
};
