// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <ContextMenu> (React) against the goldens of the legacy menu builder
// (testing/golden/rf2/__goldens__/ctx-*.json, context-menu.scenarios.ts): the
// same items and interactions give the same DOM (data-react-owned aside), the
// same placement and the same calls. The scenario that drives the returned
// element by hand (.remove()) and the legacy popovers is the imperative API's
// only (context-menu.golden.test.tsx).
// Run: npx vitest run src/renderer/ui/ContextMenu.golden
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ContextMenu } from './ContextMenu';
import { GOLDENS, SCENARIOS, golden, installLayout, runScenario } from './context-menu.scenarios';
import type { MenuApi } from './context-menu.scenarios';
import type { MenuEntry, MenuPosition } from './menu-model';
import { must } from '../../../testing/must';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

function reactApi(): MenuApi & { dispose(): void } {
  const host = document.createElement('div');
  let root: Root | null = createRoot(host);
  let shown = 0;
  const render = (items: readonly MenuEntry[] | null, position?: MenuPosition | null) => {
    shown += 1;
    must(root).render(items ? createElement(ContextMenu, { key: shown, items, position, onClose: () => must(root).render(null) }) : null);
  };
  const open = () => document.querySelector<HTMLElement>('body > .ctx-menu:not(.ctx-submenu)');
  return {
    showContextMenu(items, position) {
      act(() => render(items, position));
      return must(open());
    },
    closeContextMenu() {
      act(() => render(null));
    },
    open,
    act(fn) {
      act(fn);
    },
    tick(ms) {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    },
    dispose() {
      act(() => root?.unmount());
      root = null;
    },
  };
}

let api: ReturnType<typeof reactApi> | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
  installLayout();
});
afterEach(() => {
  api?.dispose();
  api = null;
  vi.useRealTimers();
});

for (const name of Object.keys(SCENARIOS).filter((n) => n !== 'ctx-replace-and-popovers')) {
  test(`<ContextMenu> equals the legacy builder: ${name}`, () => {
    api = reactApi();
    const drawn = runScenario(name, api);
    expect(() => golden.matchGolden(name, drawn, { dir: GOLDENS })).not.toThrow();
  });
}
