// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's one menu style: the legacy menu builder (projects-view.js,
// "--- Menus ---": showContextMenu, closeContextMenu, buildMenu, placeMenu,
// openCtxMenu) against its typed twin ui/context-menu.ts, which the pages now
// import. The same items and the same interactions (point and
// anchor placement at the window's edges, item, side-action and disabled
// clicks, submenus on hover, Escape, outside and inside pointerdowns, a second
// menu, the popovers it closes) give the same DOM and the same calls. The
// legacy outputs are the goldens in testing/golden/rf2/__goldens__/ctx-*.json,
// captured while projects-view.js still had the builder; without it the twin
// runs against the goldens alone.
// Run: npx vitest run src/renderer/ui/context-menu.golden
/// <reference types="node" />
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import * as twin from './context-menu';
import { installOpenCtxMenuGlobal } from '../../../testing/page-names/ui/context-menu';
import { GOLDENS, SCENARIOS, golden, installLayout, runScenario } from './context-menu.scenarios';
import type { MenuApi } from './context-menu.scenarios';
import { createRequire } from 'node:module';
import { unchecked } from '../../../testing/stand-in';

const LEGACY_DIR = path.join(import.meta.dirname, '../legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = createRequire(import.meta.url)('../../../testing/classic/pages.js') as { legacyOrClassic(dir: string, ...parts: string[]): string };

function block(source: string, start: string, end: string): string {
  const from = source.indexOf(start);
  if (from < 0) throw new Error(`${start} not found`);
  const to = source.indexOf(end, from);
  return source.slice(from, to);
}

function legacyApi(): MenuApi | null {
  const file = legacyOrClassic(LEGACY_DIR, 'projects-view.js');
  const source = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!source.includes('function buildMenu(') || process.env.RF2_GOLDENS_ONLY === '1') return null;
  const program = [
    fs.readFileSync(legacyOrClassic(LEGACY_DIR, 'session-config.js'), 'utf8'),
    fs.readFileSync(legacyOrClassic(LEGACY_DIR, 'utils.js'), 'utf8'),
    'var PICONS = { chevronRight: ' + block(source, '  chevronRight: (s = 11) =>', '\n').replace('  chevronRight: ', '') + ' };',
    'var openCtxMenu = null;',
    block(source, 'function closeContextMenu() {', '/**\n * Every folder a terminal'),
    ';window.__legacyCtx = { showContextMenu, closeContextMenu, open: () => openCtxMenu };',
  ].join('\n');
  window.eval(program);
  return unchecked(Reflect.get(window, '__legacyCtx'));
}

const twinApi: MenuApi = { showContextMenu: twin.showContextMenu, closeContextMenu: twin.closeContextMenu, open: twin.openContextMenu, closeOnMenu: twin.closeOnMenu };

let legacy: MenuApi | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
  installLayout();
});
afterEach(() => {
  legacy?.closeContextMenu();
  twin.closeContextMenu();
  vi.useRealTimers();
});

for (const name of Object.keys(SCENARIOS)) {
  test(`legacy menu builder: ${name} (captures the golden)`, () => {
    legacy = legacyApi();
    if (!legacy) return;
    const drawn = runScenario(name, legacy);
    expect(() => golden.expectGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
    legacy.closeContextMenu();
    legacy = null;
  });
  test(`ui/context-menu equals the legacy builder: ${name}`, () => {
    const drawn = runScenario(name, twinApi);
    expect(() => golden.matchGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
  });
}
test('openCtxMenu global reads the open menu', () => {
  const target: Record<string, unknown> = {};
  installOpenCtxMenuGlobal(target);
  expect(target.openCtxMenu, 'openCtxMenu should be null').toBeNull();
  const menu = twin.showContextMenu([{ label: 'x' }], { x: 1, y: 1 });
  expect(target.openCtxMenu, 'openCtxMenu should be the open menu').toBe(menu);
  twin.closeContextMenu();
  expect(target.openCtxMenu, 'openCtxMenu should be null again').toBeNull();
});
