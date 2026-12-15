// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The minimap's wheel, clicks and drag, and a page without a window or without events.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { EditorView } from '@codemirror/view';
import { MINIMAP_WIDTH, MinimapView } from './minimap';
import { closeEditors, draw, installCanvas, open } from '../../../testing/editor/minimap-kit';
import { nth } from '../../../testing/nth';

const DOC = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n');

beforeEach(() => { installCanvas(); });
afterEach(() => {
  closeEditors();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('the wheel', () => {
  const wheel = (view: EditorView, init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    view.dom.querySelector('.cm-minimap')?.dispatchEvent(event);
    return event;
  };

  test('scrolls the text, and keeps the page from scrolling too', () => {
    const { view, scroller } = open(DOC);
    scroller.scrollBy = vi.fn((x: number, y: number) => { scroller.scrollTop += y; scroller.scrollLeft += x; }) as never;
    const event = wheel(view, { deltaY: 30, deltaX: 5 });
    expect(scroller.scrollBy).toHaveBeenCalledWith(5, 30);
    expect(scroller.scrollTop).toBe(30);
    expect(event.defaultPrevented).toBe(true);
  });

  test('at the end of the text it lets whatever is around the editor scroll', () => {
    const { view, scroller } = open(DOC);
    scroller.scrollBy = vi.fn() as never;
    expect(wheel(view, { deltaY: 30 }).defaultPrevented).toBe(false);
  });

  test('with Ctrl held (a zoom) it does nothing', () => {
    const { view, scroller } = open(DOC);
    scroller.scrollBy = vi.fn() as never;
    expect(wheel(view, { deltaY: 30, ctrlKey: true }).defaultPrevented).toBe(false);
    expect(scroller.scrollBy).not.toHaveBeenCalled();
  });
});

describe('the pointer', () => {
  const LINES = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n');
  const TOP = 10;

  /** An editor with 100 lines (a minimap of 200 px in 100) scrolled half way, its minimap drawn at `TOP`. */
  function drawn() {
    const made = open(LINES, { height: 100, scrollHeight: 2000, scrollTop: 950 });
    const plugin = draw(made.view);
    plugin.dom.getBoundingClientRect = () => new DOMRect(500, TOP, MINIMAP_WIDTH, 100);
    plugin.dom.setPointerCapture = vi.fn();
    return { ...made, plugin, layout: plugin.layout };
  }

  const pointer = (type: string, clientY: number, init: PointerEventInit = {}) =>
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientY, pointerId: 3, ...init });
  const sliderMiddle = (layout: { sliderTop: number; sliderHeight: number } | null) => TOP + (layout?.sliderTop ?? 0) + (layout?.sliderHeight ?? 0) / 2;

  test('a click off the slider scrolls the text to put that line in the middle, and starts a drag that moves nothing', () => {
    const { view, scroller, plugin, layout } = drawn();
    const dispatch = vi.spyOn(view, 'dispatch');
    const scrollTop = scroller.scrollTop;
    // 40 px down the minimap is the line (40 + offset) / 2 + 1.
    const event = pointer('pointerdown', TOP + 40);
    plugin.dom.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    const wanted = Math.floor((40 + (layout?.offset ?? 0)) / 2) + 1;
    const effect = (nth(dispatch.mock.calls, 0)[0] as { effects: { value: { range: { from: number } } } }).effects;
    expect(effect.value.range.from).toBe(view.state.doc.line(wanted).from);
    expect(plugin.slider.classList.contains('cm-minimap-dragging')).toBe(true);
    expect(plugin.dom.setPointerCapture).toHaveBeenCalledWith(3);
    plugin.dom.dispatchEvent(pointer('pointermove', TOP + 90));
    expect(scroller.scrollTop).toBe(scrollTop);
  });

  test('a drag of the slider scrolls the editor in proportion, and its end lets go', () => {
    const { view, scroller, plugin, layout } = drawn();
    const dispatch = vi.spyOn(view, 'dispatch');
    const start = scroller.scrollTop;
    const y = sliderMiddle(layout);
    plugin.dom.dispatchEvent(pointer('pointerdown', y));
    expect(dispatch).not.toHaveBeenCalled();
    const travel = Math.max(1, Math.min(layout?.total ?? 0, 100) - (layout?.sliderHeight ?? 0));
    const ratio = (2000 - 100) / travel;
    plugin.dom.dispatchEvent(pointer('pointermove', y + 10));
    expect(scroller.scrollTop).toBeCloseTo(start + 10 * ratio, 5);
    plugin.dom.dispatchEvent(pointer('pointermove', y - 10));
    expect(scroller.scrollTop).toBeCloseTo(start - 10 * ratio, 5);
    plugin.dom.dispatchEvent(pointer('pointerup', y));
    expect(plugin.slider.classList.contains('cm-minimap-dragging')).toBe(false);
    plugin.dom.dispatchEvent(pointer('pointermove', y + 30));
    expect(scroller.scrollTop).toBeCloseTo(start - 10 * ratio, 5);
  });

  test('a cancelled drag lets go too', () => {
    const { scroller, plugin, layout } = drawn();
    const y = sliderMiddle(layout);
    plugin.dom.dispatchEvent(pointer('pointerdown', y));
    plugin.dom.dispatchEvent(pointer('pointercancel', y));
    expect(plugin.slider.classList.contains('cm-minimap-dragging')).toBe(false);
    const stay = scroller.scrollTop;
    plugin.dom.dispatchEvent(pointer('pointermove', y + 30));
    expect(scroller.scrollTop).toBe(stay);
  });

  test('a drag goes on with the layout it began with when the minimap is hidden meanwhile', () => {
    const { scroller, plugin, layout } = drawn();
    const y = sliderMiddle(layout);
    plugin.dom.dispatchEvent(pointer('pointerdown', y));
    plugin.layout = null;
    const start = scroller.scrollTop;
    plugin.dom.dispatchEvent(pointer('pointermove', y + 10));
    expect(scroller.scrollTop).toBeGreaterThan(start);
  });

  test('a drag is never faster than a pixel of the minimap for a pixel of the slider\'s travel', () => {
    const { scroller, plugin } = drawn();
    const stubbed = { ...plugin.layout, total: 1, sliderHeight: 50 } as NonNullable<typeof plugin.layout>;
    plugin.layout = stubbed;
    const y = TOP + stubbed.sliderTop + 1;
    const start = scroller.scrollTop;
    plugin.dom.dispatchEvent(pointer('pointerdown', y));
    plugin.dom.dispatchEvent(pointer('pointermove', y + 1));
    expect(scroller.scrollTop).toBe(start + (2000 - 100));
  });

  test('another button, or a minimap not drawn yet, does nothing', () => {
    const { plugin } = drawn();
    const other = pointer('pointerdown', TOP + 40, { button: 2 });
    plugin.dom.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
    expect(plugin.slider.classList.contains('cm-minimap-dragging')).toBe(false);
    plugin.layout = null;
    const none = pointer('pointerdown', TOP + 40);
    plugin.dom.dispatchEvent(none);
    expect(none.defaultPrevented).toBe(false);
  });
});

describe('a page without a window', () => {
  test('a plugin made with no window has no theme to follow', () => {
    const { view } = open(DOC);
    vi.stubGlobal('window', undefined);
    try {
      const extra = new MinimapView(view);
      expect(extra.palette).toBeNull();
      expect(() => extra.destroy()).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('a window without events', () => {
  test('a plugin made without addEventListener on the window, and let go without removeEventListener, does not throw', () => {
    const { view } = open(DOC);
    const add = window.addEventListener;
    const remove = window.removeEventListener;
    Object.defineProperty(window, 'addEventListener', { value: undefined, configurable: true, writable: true });
    Object.defineProperty(window, 'removeEventListener', { value: undefined, configurable: true, writable: true });
    try {
      const extra = new MinimapView(view);
      expect(() => extra.destroy()).not.toThrow();
    } finally {
      Object.defineProperty(window, 'addEventListener', { value: add, configurable: true, writable: true });
      Object.defineProperty(window, 'removeEventListener', { value: remove, configurable: true, writable: true });
    }
  });
});
