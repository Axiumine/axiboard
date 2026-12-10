// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a redraw of the Git Graph tab keeps (D2b-2): the table's scroll, the
// inline record's own scrolls, the Find widget's focus and text, the Branches
// dropdown open with its filter, the open and the ticked commits. Written on
// D2b's tab (a new generation of elements at every draw, restored by hand)
// before the tab kept its elements between draws, and kept as they were.
// Run: npx vitest run src/renderer/views/git-graph/redraw.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { beforeEach, expect, test, vi } from 'vitest';
import { createRequire } from 'node:module';
import { hashOf } from './golden-scenarios';
import { ROOT, openView } from './golden-drive';
import type { Golden, View } from './golden-drive';

const require = createRequire(import.meta.url);
const golden = require('../../../../testing/golden/index.js') as Golden & { missingDeps(): string };
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;

beforeEach(() => { vi.resetModules(); });

const row = (id: string) => `.gg-tbody .gg-row[data-gg-hash="${hashOf(id)}"]`;

/** jsdom has no layout: give every element of the page a scrollTop that keeps what is written to it. */
function rememberScrolls(view: View): void {
  const win = view.window as unknown as { HTMLElement: typeof HTMLElement };
  const tops = new WeakMap<Element, number>();
  Object.defineProperty(win.HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get(this: Element) { return tops.get(this) || 0; },
    set(this: Element, value: number) { tops.set(this, Number(value) || 0); },
  });
}

async function settle(view: View): Promise<void> {
  for (let i = 0; i < 3; i++) await view.settle();
}

const q = <T extends Element = HTMLElement>(view: View, selector: string): T | null =>
  view.document.querySelector(ROOT)?.querySelector<T>(selector) ?? null;

async function withView(scenario: string, fn: (view: View) => Promise<void>): Promise<void> {
  const view = await openView(golden, scenario, { react: true });
  try {
    rememberScrolls(view);
    await fn(view);
  } finally {
    if (view.unmount) await view.unmount();
    view.close();
  }
}

test('the table keeps its scroll when the open record is drawn again', { skip, timeout: TIMEOUT }, () => withView('details', async (view) => {
  await view.click(row('e1'));
  await settle(view);
  (q(view, '.gg-table-wrap') as HTMLElement).scrollTop = 37;
  await view.click('.gg-details [data-view="list"]');
  await settle(view);
  expect(q(view, '.gg-details [data-view="list"]')?.className).toContain('active');
  expect((q(view, '.gg-table-wrap') as HTMLElement).scrollTop).toBe(37);
}));

test('the inline record keeps the scroll of its files when a folder folds', { skip, timeout: TIMEOUT }, () => withView('details', async (view) => {
  await view.click(row('e1'));
  await settle(view);
  (q(view, '#gg-details-inline .gg-file-tree') as HTMLElement).scrollTop = 15;
  await view.click('.gg-details .gg-tree-folder');
  await settle(view);
  expect(q(view, '.gg-details .gg-tree-folder')?.getAttribute('aria-expanded') ?? 'false').toBe('false');
  expect((q(view, '#gg-details-inline .gg-file-tree') as HTMLElement).scrollTop).toBe(15);
}));

test('Find keeps the focus and its text when the tab is drawn again', { skip, timeout: TIMEOUT }, () => withView('find', async (view) => {
  await view.click('#gg-find-btn');
  await settle(view);
  expect(view.document.activeElement?.id).toBe('gg-find-input');
  await view.input('#gg-find-input', 'the');
  await settle(view);
  await view.click(row('b2'));
  await settle(view);
  const input = q<HTMLInputElement>(view, '#gg-find-input') as HTMLInputElement;
  expect(input.value).toBe('the');
  expect(view.document.activeElement).toBe(input);
  expect(q(view, row('b2'))?.classList.contains('gg-row-selected')).toBe(true);
}));

test('the Branches dropdown stays open with its filter when a branch is picked', { skip, timeout: TIMEOUT }, () => withView('branches-menu', async (view) => {
  await view.click('#gg-branches-btn');
  await settle(view);
  await view.input('#gg-branches-filter', 'feature');
  await settle(view);
  const box = q<HTMLInputElement>(view, '.gg-branches-list input[data-name^="feature"]') as HTMLInputElement;
  const name = box.dataset.name as string;
  await view.click(box);
  await settle(view);
  const menu = q(view, '#gg-branches-menu') as HTMLElement;
  expect(menu.style.display).toBe('block');
  expect((q<HTMLInputElement>(view, '#gg-branches-filter') as HTMLInputElement).value).toBe('feature');
  const shown = [...menu.querySelectorAll<HTMLElement>('.gg-branches-list .gg-branches-row')].filter(el => el.style.display !== 'none').map(el => el.dataset.name);
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.every(n => String(n).includes('feature'))).toBe(true);
  expect((q<HTMLInputElement>(view, `.gg-branches-list input[data-name="${name}"]`) as HTMLInputElement).checked).toBe(false);
}));

test('the ticked commits and the open one stay so when the tab is drawn again', { skip, timeout: TIMEOUT }, () => withView('selection', async (view) => {
  await view.click('#gg-select-menu-btn');
  const items = [...view.document.querySelectorAll<HTMLElement>('.ctx-menu .ctx-item')];
  const enable = items.find(el => el.querySelector('.ctx-label')?.textContent === 'Enable Selection') as HTMLElement;
  await view.click(enable);
  await settle(view);
  await view.click(`${row('d1')} .gg-select-box`);
  await settle(view);
  await view.click(row('e1'));
  await settle(view);
  const ticked = q(view, row('d1')) as HTMLElement;
  expect(ticked.classList.contains('gg-row-checked')).toBe(true);
  expect((ticked.querySelector('.gg-select-box') as HTMLInputElement).checked).toBe(true);
  expect(q(view, row('e1'))?.classList.contains('gg-row-selected')).toBe(true);
  expect(q(view, '#gg-selected-count')?.textContent).toBe('1 selected');
}));

// D2b-2: the tab keeps its elements between draws and listens through React,
// so nothing drawn carries a listener property set by hand.
test('a redraw keeps the elements of the tab, and no drawn element has a listener set by hand', { skip, timeout: TIMEOUT }, () => withView('details', async (view) => {
  const wrapBefore = q(view, '.gg-table-wrap');
  const rowBefore = q(view, row('d1'));
  const toolbarButton = q(view, '#gg-refresh-btn');
  await view.click(row('e1'));
  await settle(view);
  await view.click('.gg-details [data-view="list"]');
  await settle(view);
  expect(q(view, '.gg-table-wrap')).toBe(wrapBefore);
  expect(q(view, row('d1'))).toBe(rowBefore);
  expect(q(view, '#gg-refresh-btn')).toBe(toolbarButton);
  // The tab's own body (the Git workspace's nav around it is the workspace's).
  await view.click('#gg-find-btn');
  await view.click('#gg-settings-btn');
  await view.click('#gg-branches-btn');
  await settle(view);
  expect(q(view, '#gg-find-input')).not.toBeNull();
  expect((q(view, '#gg-settings-drawer') as HTMLElement).style.display).toBe('block');
  expect((q(view, '#gg-branches-menu') as HTMLElement).style.display).toBe('block');
  const root = view.document.querySelector(`${ROOT} #git-workspace-view`) as HTMLElement;
  // React itself sets onclick to an empty function on the elements it handles clicks of (for Safari): not a listener.
  const byHand = (fn: unknown) => typeof fn === 'function' && !/^function noop/.test(String(fn));
  const names = ['onclick', 'oncontextmenu', 'ondblclick', 'onchange', 'oninput', 'onkeydown', 'onscroll', 'onpointerdown', 'onmouseenter'] as const;
  const wired = [...root.querySelectorAll<HTMLElement>('*')].filter(el => names.some(name => byHand(el[name])));
  expect(wired.map(el => el.outerHTML.slice(0, 80))).toEqual([]);
}));
