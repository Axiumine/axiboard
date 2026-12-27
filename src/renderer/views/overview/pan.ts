// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- The Session Overview's hand tool ---
// A button at the right end of the page's header, on the Sessions tab. While it
// is on, a shield over the page's body takes the mouse: no click reaches a card,
// a terminal or a docked pane, the pointer is a hand, and a drag moves the
// sessions up, down, left and right. A drag scrolls what can scroll (the
// carousel under the pointer, then the page); past the edge it moves the whole
// cards area, so it works in Grid (fit) too. The wheel scrolls the same way,
// never past the edge. The button turns it off and the sessions stay where they
// are; a double click puts the cards area back. The keyboard is left alone: it
// stays with the terminal in focus, Esc included.
//
// This was the classic script session-overview-pan.js (R18b). Its names are page globals only in the
// tests' worlds (testing/page-names/views/overview/pan.ts); it registered nothing at load. overview.ts reaches it through typeof guards:
// mountOverviewPan and unmountOverviewPan with the page, resetOverviewPan when the
// page's cards change as a whole (another page of cards, another layout).
//
// The button is React (PanParts.tsx): `button.ov-pan-btn` is the element this file
// makes and appends to the page's header, with a React root on it that draws the
// hand; the click that turns the tool on and off is a listener on that button, as
// overview.ts does on its cards and group headers (a React root's container has no
// props). Its title, aria-label, aria-pressed and `active` class are written on it
// by paintOverviewPanButton, as before. The shield is an element with no content:
// made here when the tool turns on, with the pointer and wheel listeners the
// classic script gave it.
//
// Depends on ovState (overview.ts), imported. The calls between this module's
// own functions go through `own` at call time, so one that a test replaced is
// the one that runs.
import { createElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { ovState } from './overview';
import { PanIcon } from './PanParts';
import { present } from '../../../common/present';

// ---- Types ----

type ScrollProp = 'scrollLeft' | 'scrollTop';

interface PanDrag {
  pointerId: number;
  x: number;
  y: number;
  carousel: HTMLElement | null;
}

interface PanState {
  button: HTMLButtonElement | null;
  body: HTMLElement | null;
  shield: HTMLElement | null;
  x: number;
  y: number;
  drag: PanDrag | null;
}

// ---- Constants and state ----

export const OV_PAN_MIN_VISIBLE = 80; // px of the cards area a drag always leaves in view
export const OV_PAN_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-6-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>';

export const ovPan: PanState = {
  button: null,
  body: null, // .ov-body while the page has the tool
  shield: null, // over the body while the tool is on
  x: 0, // how far the cards area is moved past the edge
  y: 0,
  drag: null, // { pointerId, x, y, carousel }
};

/**
 * One axis of a move of `delta` pixels (positive: the sessions go right, or
 * down). `offset` is how far the cards area is already moved past the edge; it
 * comes back first. Then the `scrollers` take the move in order, by their
 * `prop` (scrollLeft or scrollTop), and what none takes moves the area.
 * Returns the new offset.
 */
export function overviewPanAxis(delta: number, offset: number, scrollers: HTMLElement[], prop: ScrollProp): number {
  if (offset * delta < 0) {
    const back = Math.sign(delta) * Math.min(Math.abs(offset), Math.abs(delta));
    offset += back;
    delta -= back;
  }
  let scrolled = false;
  for (const el of scrollers) {
    if (!delta) break;
    const before = el[prop];
    el[prop] = before - delta;
    const taken = before - el[prop];
    if (taken) scrolled = true;
    delta -= taken;
  }
  // A fraction left over by a rounded scroll position is no move past the edge.
  if (scrolled && Math.abs(delta) < 1) return offset;
  return offset + delta;
}

/** An offset that keeps part of an area `size` pixels long in view. */
export function clampOverviewPan(offset: number, size: number): number {
  const max = Math.max(0, size - OV_PAN_MIN_VISIBLE);
  return Math.min(max, Math.max(-max, offset));
}

export function isOverviewPanOn(): boolean {
  return !!ovPan.shield;
}

/** mountSessionOverview's hook: the button at the end of the page's header. */
export function mountOverviewPan(root: HTMLElement): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ov-pan-btn';
  mountIsland(button, createElement(PanIcon), { sync: true });
  button.addEventListener('click', () => own.setOverviewPan(!own.isOverviewPanOn()));
  present(root.querySelector('.ov-header'), 'page header').appendChild(button);
  ovPan.button = button;
  ovPan.body = root.querySelector('.ov-body');
  own.paintOverviewPanButton();
}

/** unmountSessionOverview's hook: the next page starts with the tool off. */
export function unmountOverviewPan(): void {
  const button = ovPan.button;
  if (!button) return;
  own.setOverviewPan(false);
  own.resetOverviewPan();
  unmountIsland(button, { sync: true });
  button.remove();
  ovPan.button = ovPan.body = null;
}

export function paintOverviewPanButton(): void {
  const button = present(ovPan.button, 'hand button');
  const on = own.isOverviewPanOn();
  button.title = on ? 'Hand tool on: drag to move the sessions, double click to put them back. Click to turn it off' : 'Move the sessions with the mouse (hand tool)';
  button.setAttribute('aria-label', 'Hand tool');
  button.setAttribute('aria-pressed', String(on));
  button.classList.toggle('active', on);
}

export function setOverviewPan(on: boolean): void {
  if (!ovPan.button || on === own.isOverviewPanOn()) return;
  if (on) {
    const shield = document.createElement('div');
    shield.className = 'ov-pan-shield';
    shield.addEventListener('pointerdown', own.onOverviewPanDown);
    shield.addEventListener('pointermove', own.onOverviewPanMove);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) shield.addEventListener(type, own.endOverviewPanDrag);
    shield.addEventListener('wheel', own.onOverviewPanWheel, { passive: false });
    shield.addEventListener('dblclick', () => own.resetOverviewPan());
    shield.addEventListener('contextmenu', (e) => e.preventDefault());
    present(ovPan.body, 'page body').appendChild(shield);
    ovPan.shield = shield;
  } else {
    ovPan.drag = null;
    present(ovPan.shield, 'hand shield').remove();
    ovPan.shield = null;
  }
  own.paintOverviewPanButton();
}

/** The carousel under the pointer, if any: it scrolls before the page does. */
export function overviewCarouselAt(x: number, y: number): HTMLElement | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const carousel = el.closest<HTMLElement>('.ov-group-cards');
    if (carousel) return carousel;
  }
  return null;
}

export function onOverviewPanDown(e: PointerEvent): void {
  // The left button, or the middle one.
  if (e.button !== 0 && e.button !== 1) return;
  e.preventDefault();
  ovPan.drag = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, carousel: own.overviewCarouselAt(e.clientX, e.clientY) };
  const shield = present(ovPan.shield, 'hand shield');
  shield.setPointerCapture(e.pointerId);
  shield.classList.add('dragging');
}

export function onOverviewPanMove(e: PointerEvent): void {
  const drag = ovPan.drag;
  if (!drag || e.pointerId !== drag.pointerId) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  drag.x = e.clientX;
  drag.y = e.clientY;
  const el = ovState.cardsEl;
  const scrollers = [drag.carousel, el].filter((scroller): scroller is HTMLElement => !!scroller);
  // A maximized card fills the area: there is nothing to move past the edge.
  if (ovState.maximized || !el) return;
  ovPan.x = own.clampOverviewPan(own.overviewPanAxis(dx, ovPan.x, scrollers, 'scrollLeft'), el.clientWidth);
  ovPan.y = own.clampOverviewPan(own.overviewPanAxis(dy, ovPan.y, scrollers, 'scrollTop'), el.clientHeight);
  own.paintOverviewPan();
}

export function endOverviewPanDrag(): void {
  ovPan.drag = null;
  ovPan.shield?.classList.remove('dragging');
}

/** The wheel scrolls (Shift: across), and never moves the area past the edge. */
export function onOverviewPanWheel(e: WheelEvent): void {
  e.preventDefault();
  if (ovState.maximized) return;
  const across = e.shiftKey && !e.deltaX;
  const scrollers = [own.overviewCarouselAt(e.clientX, e.clientY), ovState.cardsEl].filter((scroller): scroller is HTMLElement => !!scroller);
  own.overviewPanAxis(-(across ? e.deltaY : e.deltaX), 0, scrollers, 'scrollLeft');
  if (!across) own.overviewPanAxis(-e.deltaY, 0, scrollers, 'scrollTop');
}

/** The cards area where the offsets say (session-overview.css, [data-panned]). */
export function paintOverviewPan(): void {
  const el = ovState.cardsEl;
  if (!el) return;
  el.style.setProperty('--ov-pan-x', `${ovPan.x}px`);
  el.style.setProperty('--ov-pan-y', `${ovPan.y}px`);
  // An attribute, not a class: drawOverviewCards rewrites .ov-cards' classes.
  if (ovPan.x || ovPan.y) el.dataset.panned = '';
  else delete el.dataset.panned;
}

export function resetOverviewPan(): void {
  ovPan.x = ovPan.y = 0;
  own.paintOverviewPan();
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** Every function the classic script declared, as the page global it was. */
const functions = {
  overviewPanAxis,
  clampOverviewPan,
  isOverviewPanOn,
  mountOverviewPan,
  unmountOverviewPan,
  paintOverviewPanButton,
  setOverviewPan,
  overviewCarouselAt,
  onOverviewPanDown,
  onOverviewPanMove,
  endOverviewPanDrag,
  onOverviewPanWheel,
  paintOverviewPan,
  resetOverviewPan,
};

type PanPage = typeof functions;

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own: PanPage = { ...functions };

/** The constants and the state the classic script declared. */
const constants = { OV_PAN_MIN_VISIBLE, OV_PAN_ICON, ovPan };

/** What the tests' page names publish (testing/page-names/views/overview): the functions, the table the calls between them go through, and the constants. */
export const overviewPanPage = { functions, calls: own, constants };
