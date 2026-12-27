// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions tab's "Filter & view" popover: the overview's panel in a box under the bar's button.
import { createElement } from 'react';
import { present } from '../../../common/present';
import { elementOf, nodeOf } from '../../ui/event-target';
import { mountIsland, unmountIsland } from '../../app/mount';
import { placeOverlay } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { SessionsViewPopover } from './SessionsBar';
import type { SessionsTabState } from './sessions-tab-types';

/** The popover's functions, as the calls between them go. */
interface PopoverCalls {
  closeSessionsViewPopover(): void;
  onSessionsViewOutside: (e: Event) => void;
  onSessionsViewKey: (e: KeyboardEvent) => void;
}

export interface PopoverHost {
  readonly state: SessionsTabState;
  /** Read when used: a test replaces one. */
  readonly own: () => PopoverCalls;
  /** The bar drawn with its "Filter & view" button open or not. */
  readonly markBarView: (open: boolean) => void;
  /** The overview's panel: whether the page has it, and its place here and back. */
  readonly panel: { available(): boolean; show(at: HTMLElement): void; hide(from: HTMLElement): void };
}

/** The "Filter & view" button shows whether its popover is open (the bar's state when it is the bar's). */
function markViewAnchor({ state, markBarView }: PopoverHost, anchor: HTMLElement, open: boolean): void {
  if (state.bar && anchor.parentNode && state.bar.contains(anchor) && anchor.classList.contains('ax-view')) {
    markBarView(open);
    return;
  }
  anchor.setAttribute('aria-expanded', String(open));
  anchor.classList.toggle('active', open);
}

// The view popover's outside-press and Escape listeners (on this document and the sidebar window's).
let viewPopoverStops: Array<() => void> = [];

function stopViewPopoverListeners(): void {
  const stops = viewPopoverStops;
  viewPopoverStops = [];
  for (const stop of stops) stop();
}

/** A press outside (the anchor toggles it itself) or Esc closes the popover. */
function listenForClose(host: PopoverHost, pop: HTMLElement): void {
  setTimeout(() => {
    if (host.state.viewPopover?.pop !== pop) return;
    stopViewPopoverListeners();
    const stopOutside = listenOnBothWindows('document', 'mousedown', host.own().onSessionsViewOutside, { capture: true });
    const stopKey = listenOnBothWindows('document', 'keydown', host.own().onSessionsViewKey, { capture: true });
    viewPopoverStops = [stopOutside, stopKey];
  }, 0);
}

/** Puts the box under its button, inside the window the button is in. */
function placeUnder(pop: HTMLElement, anchor: HTMLElement): void {
  const view = pop.ownerDocument.defaultView || window;
  const box = anchor.getBoundingClientRect();
  pop.style.top = `${Math.round(box.bottom + 6)}px`;
  pop.style.left = `${Math.round(Math.max(8, Math.min(box.left, view.innerWidth - pop.offsetWidth - 8)))}px`;
  pop.style.maxHeight = `${Math.max(200, Math.round(view.innerHeight - box.bottom - 24))}px`;
}

function toggle(host: PopoverHost, anchor: HTMLElement): void {
  if (host.state.viewPopover) {
    host.own().closeSessionsViewPopover();
    return;
  }
  // A page without the overview's panel (the sessions tab goldens' pages): no popover. Asked when called, as the
  // script did; every window of the app has it.
  if (!host.panel.available()) return;
  // The root's container: React draws the panel's place in it.
  const pop = document.createElement('div');
  pop.className = 'ax-view-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Filter and view');
  const panel: { at: HTMLDivElement | null } = { at: null };
  placeOverlay(pop, 'menu');
  mountIsland(
    pop,
    createElement(SessionsViewPopover, {
      panelRef: (node) => {
        if (node) panel.at = node;
      },
    }),
    { sync: true },
  );
  placeUnder(pop, anchor);
  const panelEl = present(panel.at || pop.querySelector<HTMLElement>('.ovp-in-bar'), '.ovp-in-bar');
  host.state.viewPopover = { pop, panel: panelEl, anchor };
  markViewAnchor(host, anchor, true);
  host.panel.show(panelEl);
  listenForClose(host, pop);
}

function onOutside(host: PopoverHost, e: Event): void {
  const open = host.state.viewPopover;
  const target = nodeOf(e.target);
  if (!open || open.pop.contains(target) || open.anchor.contains(target)) return;
  // A menu the panel opened (a select's own list is native) is part of it.
  if (elementOf(target)?.closest('.context-menu')) return;
  host.own().closeSessionsViewPopover();
}

function onKey(host: PopoverHost, e: KeyboardEvent): void {
  if (e.key !== 'Escape' || !host.state.viewPopover) return;
  e.stopPropagation();
  const anchor = host.state.viewPopover.anchor;
  host.own().closeSessionsViewPopover();
  anchor.focus();
}

function close(host: PopoverHost): void {
  const open = host.state.viewPopover;
  if (!open) return;
  host.state.viewPopover = null;
  stopViewPopoverListeners();
  host.panel.hide(open.panel);
  unmountIsland(open.pop, { sync: true });
  open.pop.remove();
  markViewAnchor(host, open.anchor, false);
}

export function viewPopover(host: PopoverHost) {
  return {
    toggleSessionsViewPopover: (anchor: HTMLElement): void => toggle(host, anchor),
    onSessionsViewOutside: (e: Event): void => onOutside(host, e),
    onSessionsViewKey: (e: KeyboardEvent): void => onKey(host, e),
    closeSessionsViewPopover: (): void => close(host),
  };
}
