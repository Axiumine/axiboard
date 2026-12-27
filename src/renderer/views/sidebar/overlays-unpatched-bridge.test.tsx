// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bridge the unpatched overlay scenarios use (overlays-detached-ui.scenarios.tsx): what it answers when the page asks for
// what the real bridge does and this one leaves out.
import { expect, test } from 'vitest';
import { unpatchedBridge } from './overlays-detached-ui.scenarios';
import { unchecked } from '../../../../testing/stand-in';

/** An event of `win`'s own kind, dispatched on `target` (a node of that window's document). */
function fire(win: Window, target: EventTarget, type: string): void {
  target.dispatchEvent(new (unchecked<typeof globalThis>(win).Event)(type, { bubbles: true }));
}

test('it opens no window of its own, has not just been used and moves nothing', () => {
  const bridge = unpatchedBridge(window);
  expect(bridge.openWindow('side')).toBeNull();
  expect(bridge.justUsed()).toBe(false);
  const element = document.createElement('div');
  bridge.bringTo(element, document.body);
  expect(element.parentElement).toBeNull();
});

test('it follows a window attached and detached, and where the user pressed last', () => {
  const frame = document.body.appendChild(document.createElement('iframe'));
  const child = unchecked<Window>(frame.contentWindow);
  const bridge = unpatchedBridge(window);
  expect(bridge.window()).toBeNull();
  bridge.detach();
  let heard = 0;
  const stop = bridge.subscribe(() => {
    heard++;
  });
  bridge.attach(child);
  expect(bridge.window()).toBe(child);
  expect(bridge.activeWindow()).toBeNull();
  fire(child, child.document.body, 'pointerdown');
  expect(bridge.activeWindow()).toBe(child);
  window.dispatchEvent(new Event('keydown'));
  expect(bridge.activeWindow()).toBeNull();
  fire(child, child.document.body, 'pointerdown');
  bridge.detach();
  expect(bridge.window()).toBeNull();
  expect(bridge.activeWindow()).toBeNull();
  expect(heard).toBe(2);
  stop();
  bridge.attach(child);
  expect(heard).toBe(2);
  frame.remove();
});
