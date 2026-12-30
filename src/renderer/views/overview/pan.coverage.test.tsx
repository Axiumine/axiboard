// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's hand tool: the arithmetic of a move (the carousel and the page scroll first, what is left
// moves the cards area past its edge), the button that turns it on and off, the shield that takes the mouse, a drag
// and the wheel.
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { installBrowserParts, resetWorld } from '../../../../testing/overview-kit';
import { ovState } from './overview';
import * as pan from './pan';
import { first } from '../../../../testing/must';
import { overviewEntry } from '../../../../testing/overview-stand-ins';
import { partly } from '../../../../testing/stand-in';
import { queryOf } from '../../../../testing/test-dom';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

beforeAll(installBrowserParts);

/** Makes `target` scroll between 0 and `max` on both axes, as a scrollable element does (jsdom keeps any value). */
function limitScroll<T extends object>(target: T, start: number, max: number): T {
  let left = start;
  let top = start;
  return Object.defineProperties(target, {
    scrollLeft: {
      configurable: true,
      get: () => left,
      set: (next: number) => {
        left = Math.min(max, Math.max(0, next));
      },
    },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (next: number) => {
        top = Math.min(max, Math.max(0, next));
      },
    },
  });
}
const scroller = (start: number, max: number): HTMLElement => limitScroll(partly<HTMLElement>({}), start, max);

describe('one axis of a move', () => {
  test('a move against the offset first brings the offset back', () => {
    expect(pan.overviewPanAxis(30, -50, [], 'scrollLeft')).toBe(-20);
    expect(pan.overviewPanAxis(80, -50, [], 'scrollLeft')).toBe(30);
    expect(pan.overviewPanAxis(-30, 50, [], 'scrollTop')).toBe(20);
  });

  test('the scrollers take what they can, in order, and the area takes the rest', () => {
    const one = scroller(10, 100);
    const two = scroller(0, 100);
    expect(pan.overviewPanAxis(15, 0, [one, two], 'scrollLeft')).toBe(5);
    expect(one.scrollLeft).toBe(0);
    expect(two.scrollLeft).toBe(0);
  });

  test('a scroller that takes it all leaves no move past the edge, and nothing to take it all goes to the offset', () => {
    const roomy = scroller(50, 100);
    expect(pan.overviewPanAxis(20, 0, [roomy], 'scrollLeft')).toBe(0);
    expect(roomy.scrollLeft).toBe(30);
    expect(pan.overviewPanAxis(7, 3, [], 'scrollLeft')).toBe(10);
    expect(pan.overviewPanAxis(0, 3, [scroller(5, 9)], 'scrollLeft')).toBe(3);
  });

  test('a fraction left over by a rounded scroll position is no move past the edge', () => {
    const rounding = scroller(10, 100);
    expect(pan.overviewPanAxis(10.4, 0, [rounding], 'scrollLeft')).toBe(0);
  });

  test('the offset always leaves part of the area in view', () => {
    expect(pan.clampOverviewPan(1000, 500)).toBe(420);
    expect(pan.clampOverviewPan(-1000, 500)).toBe(-420);
    expect(pan.clampOverviewPan(12, 500)).toBe(12);
    expect(pan.clampOverviewPan(12, 40)).toBe(0);
  });
});

/** The page's header and body, with the cards area in it, as mountSessionOverview leaves them. */
function page(): { root: HTMLElement; body: HTMLElement; cards: HTMLElement } {
  const root = document.createElement('div');
  root.innerHTML = '<div class="ov-header"></div><div class="ov-body"><div class="ov-cards"></div></div>';
  document.body.appendChild(root);
  const cards = first(root, '.ov-cards');
  ovState.cardsEl = cards;
  return { root, body: first(root, '.ov-body'), cards };
}

function pointer(type: string, init: { id?: number; x?: number; y?: number; button?: number } = {}): PointerEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.x ?? 0, clientY: init.y ?? 0, button: init.button ?? 0 });
  Object.defineProperty(event, 'pointerId', { value: init.id ?? 1 });
  return partly<PointerEvent>(event);
}

beforeEach(() => {
  resetWorld();
});
afterEach(() => {
  pan.unmountOverviewPan();
  ovState.cardsEl = null;
  ovState.maximized = null;
  document.body.innerHTML = '';
});

describe('the button and the shield', () => {
  test('the button sits at the end of the header, off, with its title', () => {
    const { root } = page();
    pan.mountOverviewPan(root);
    const button = queryOf(root, '.ov-pan-btn', HTMLButtonElement);
    expect(button.parentElement?.className).toBe('ov-header');
    expect(button.querySelector('svg')).not.toBeNull();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.title).toBe('Move the sessions with the mouse (hand tool)');
    expect(pan.isOverviewPanOn()).toBe(false);
  });

  test('a click turns it on, with a shield over the body, and a click again turns it off', () => {
    const { root, body } = page();
    pan.mountOverviewPan(root);
    const button = queryOf(root, '.ov-pan-btn', HTMLButtonElement);
    button.click();
    expect(pan.isOverviewPanOn()).toBe(true);
    expect(body.querySelector('.ov-pan-shield')).not.toBeNull();
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.classList.contains('active')).toBe(true);
    expect(button.title).toMatch(/^Hand tool on/);
    button.click();
    expect(pan.isOverviewPanOn()).toBe(false);
    expect(body.querySelector('.ov-pan-shield')).toBeNull();
    expect(button.classList.contains('active')).toBe(false);
  });

  test('setting it to what it is, or without a button, changes nothing', () => {
    pan.setOverviewPan(true);
    expect(pan.isOverviewPanOn()).toBe(false);
    const { root } = page();
    pan.mountOverviewPan(root);
    pan.setOverviewPan(false);
    expect(pan.isOverviewPanOn()).toBe(false);
    pan.setOverviewPan(true);
    pan.setOverviewPan(true);
    expect(root.querySelectorAll('.ov-pan-shield')).toHaveLength(1);
  });

  test('closing the page puts the tool and the cards back, and a page that never had it closes quietly', () => {
    pan.unmountOverviewPan();
    const { root, cards } = page();
    pan.mountOverviewPan(root);
    pan.setOverviewPan(true);
    ovState.maximized = null;
    pan.onOverviewPanMove(pointer('pointermove'));
    Object.assign(pan.ovPan, { x: 30, y: 40 });
    pan.paintOverviewPan();
    expect(cards.dataset.panned).toBe('');
    pan.unmountOverviewPan();
    expect(root.querySelector('.ov-pan-btn')).toBeNull();
    expect(root.querySelector('.ov-pan-shield')).toBeNull();
    expect(cards.hasAttribute('data-panned')).toBe(false);
    expect(cards.style.getPropertyValue('--ov-pan-x')).toBe('0px');
    expect(pan.ovPan.button).toBeNull();
  });
});

describe('a drag and the wheel', () => {
  function tool(): { shield: HTMLElement; cards: HTMLElement; body: HTMLElement } {
    const { root, body, cards } = page();
    limitScroll(cards, 0, 0);
    pan.mountOverviewPan(root);
    pan.setOverviewPan(true);
    return { shield: first(body, '.ov-pan-shield'), cards, body };
  }

  test('the left or middle button starts a drag, which captures the pointer; the right one does not', () => {
    const { shield } = tool();
    shield.dispatchEvent(pointer('pointerdown', { button: 2 }));
    expect(pan.ovPan.drag).toBeNull();
    const down = pointer('pointerdown', { id: 7, x: 5, y: 6, button: 1 });
    shield.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(pan.ovPan.drag).toEqual({ pointerId: 7, x: 5, y: 6, carousel: null });
    expect(shield.classList.contains('dragging')).toBe(true);
    expect(shield.setPointerCapture).toHaveBeenCalledWith(7);
  });

  test('a drag moves the cards area past its edge, clamped, and shows it', () => {
    const { shield, cards } = tool();
    shield.dispatchEvent(pointer('pointerdown', { x: 100, y: 100 }));
    shield.dispatchEvent(pointer('pointermove', { x: 130, y: 90 }));
    expect([pan.ovPan.x, pan.ovPan.y]).toEqual([30, -10]);
    expect(cards.style.getPropertyValue('--ov-pan-x')).toBe('30px');
    expect(cards.style.getPropertyValue('--ov-pan-y')).toBe('-10px');
    expect(cards.hasAttribute('data-panned')).toBe(true);
    shield.dispatchEvent(pointer('pointermove', { x: 5000, y: 100 }));
    expect(pan.ovPan.x).toBe(Math.max(0, cards.clientWidth - pan.OV_PAN_MIN_VISIBLE));
  });

  test('the carousel under the pointer scrolls before the page does', () => {
    const { shield, cards } = tool();
    const carousel = document.createElement('div');
    carousel.className = 'ov-group-cards';
    cards.appendChild(carousel);
    const inner = document.createElement('span');
    carousel.appendChild(inner);
    vi.mocked(document.elementsFromPoint).mockReturnValueOnce([document.body, inner]);
    expect(pan.overviewCarouselAt(1, 2)).toBe(carousel);
    expect(pan.overviewCarouselAt(1, 2)).toBeNull();
    vi.mocked(document.elementsFromPoint).mockReturnValueOnce([inner]);
    shield.dispatchEvent(pointer('pointerdown', { x: 0, y: 0 }));
    expect(pan.ovPan.drag?.carousel).toBe(carousel);
  });

  test('another pointer, no drag, a maximized card or no cards area move nothing', () => {
    const { shield } = tool();
    shield.dispatchEvent(pointer('pointermove', { x: 50 }));
    expect(pan.ovPan.x).toBe(0);
    shield.dispatchEvent(pointer('pointerdown', { id: 1 }));
    shield.dispatchEvent(pointer('pointermove', { id: 2, x: 50 }));
    expect(pan.ovPan.x).toBe(0);
    ovState.maximized = overviewEntry();
    shield.dispatchEvent(pointer('pointermove', { id: 1, x: 50 }));
    expect(pan.ovPan.x).toBe(0);
    ovState.maximized = null;
    ovState.cardsEl = null;
    shield.dispatchEvent(pointer('pointermove', { id: 1, x: 80 }));
    expect(pan.ovPan.x).toBe(0);
    pan.paintOverviewPan();
  });

  test('letting go, cancelling or losing the pointer ends the drag', () => {
    const { shield } = tool();
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      shield.dispatchEvent(pointer('pointerdown'));
      expect(shield.classList.contains('dragging')).toBe(true);
      shield.dispatchEvent(pointer(type));
      expect(pan.ovPan.drag).toBeNull();
      expect(shield.classList.contains('dragging')).toBe(false);
    }
    pan.setOverviewPan(false);
    pan.endOverviewPanDrag();
  });

  test('the wheel scrolls (Shift: across) and never moves the area past the edge', () => {
    const { shield, cards } = tool();
    limitScroll(cards, 0, 500);
    const wheel = (init: WheelEventInit): WheelEvent => {
      const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
      shield.dispatchEvent(event);
      return event;
    };
    expect(wheel({ deltaY: 40 }).defaultPrevented).toBe(true);
    expect(cards.scrollTop).toBe(40);
    wheel({ deltaX: 25 });
    expect(cards.scrollLeft).toBe(25);
    wheel({ deltaY: 10, shiftKey: true });
    expect(cards.scrollLeft).toBe(35);
    ovState.maximized = overviewEntry();
    wheel({ deltaY: 100 });
    expect(cards.scrollTop).toBe(40);
    expect([pan.ovPan.x, pan.ovPan.y]).toEqual([0, 0]);
  });

  test('a double click puts the cards area back, and the right click is no menu', () => {
    const { shield, cards } = tool();
    Object.assign(pan.ovPan, { x: 12, y: 9 });
    pan.paintOverviewPan();
    shield.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect([pan.ovPan.x, pan.ovPan.y]).toEqual([0, 0]);
    expect(cards.hasAttribute('data-panned')).toBe(false);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    shield.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
  });
});
