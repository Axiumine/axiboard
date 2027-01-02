// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Tooltips for the tabs of the sidebar's strip (R21) ---
// Each says what its tab is. The Task Manager's and Stats' also hold a button
// that opens that page in a window of its own (main openToolWindow), next to
// the name; a click on the tab itself opens it in the main area, as before.
// The pointer can move from the tab onto its tooltip to reach that button: the
// tooltip waits a moment before it goes. Tabs carry data-tip (the name) and
// data-window (the window kind, when there is one).
// The tooltip is React, a portal into the body of the window its tab is in
// (the main one, or the detached sidebar's); the tabs are the strip's static
// buttons, heard where they are.
import { useCallback, useLayoutEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { ICONS } from '../../ui/icons';
import { svgElements } from '../../ui/Icon';
import { useGlobalEvent } from './owner-document';
import { nodeOf } from '../../ui/event-target';
import { maybe } from '../../../common/maybe';
import { EVERY_PROJECT, MAP_TAB } from '../../../common/session-map-window';

const SHOW_AFTER_MS = 350;
const HIDE_AFTER_MS = 200;
const TIP_ID = 'sidebar-tip';

interface TipState {
  hidden: boolean;
  /** Once shown, the tooltip keeps its id. */
  named: boolean;
  label: string;
  kind: string | null;
  /** The body it is in (the window of the tab it last pointed at). */
  body: HTMLElement;
  left: number | null;
  top: number | null;
}

/** The tooltip outside React: the tab it points at, its node, and the waits before it shows and goes. */
interface Tips {
  current: HTMLElement | null;
  node: HTMLDivElement | null;
  off: (() => void) | null;
  showTimer: ReturnType<typeof setTimeout> | undefined;
  hideTimer: ReturnType<typeof setTimeout> | undefined;
  readonly setState: Dispatch<SetStateAction<TipState>>;
}

function placeTip(tips: Tips, tab: HTMLElement): void {
  // The window the tab is in: the main one, or the sidebar's own.
  const view = tab.ownerDocument.defaultView || window;
  const rect = tab.getBoundingClientRect();
  const width = tips.node?.offsetWidth ?? 0;
  if (tab.closest('#sidebar.collapsed')) {
    // In the column of a compact sidebar: beside it, where it covers no other button.
    const top = rect.top + (rect.height - (tips.node?.offsetHeight ?? 0)) / 2;
    flushSync(() => tips.setState((now) => ({ ...now, left: Math.round(rect.right + 10), top: Math.round(top) })));
    return;
  }
  const left = Math.max(6, Math.min(rect.left + rect.width / 2 - width / 2, view.innerWidth - width - 6));
  flushSync(() => tips.setState((now) => ({ ...now, left: Math.round(left), top: Math.round(rect.bottom + 6) })));
}

function hideTip(tips: Tips): void {
  clearTimeout(tips.showTimer);
  clearTimeout(tips.hideTimer);
  tips.current?.removeAttribute('aria-describedby');
  tips.current = null;
  flushSync(() => tips.setState((now) => ({ ...now, hidden: true })));
}

function hideTipSoon(tips: Tips): void {
  clearTimeout(tips.hideTimer);
  tips.hideTimer = setTimeout(() => hideTip(tips), HIDE_AFTER_MS);
}

function showTip(tips: Tips, tab: HTMLElement): void {
  clearTimeout(tips.showTimer);
  clearTimeout(tips.hideTimer);
  tips.current = tab;
  tab.setAttribute('aria-describedby', TIP_ID);
  // A document may have no body, whatever its type says.
  const body = maybe(tab.ownerDocument.body) || document.body;
  flushSync(() => tips.setState((now) => ({ ...now, hidden: false, named: true, label: tab.dataset.tip || '', kind: tab.dataset.window || null, body })));
  placeTip(tips, tab);
}

/**
 * The tooltip's own native listeners, as the legacy element had (mouseenter,
 * mouseleave, focusout): on each node React makes for it (a new one when it
 * goes to the other window's body).
 */
function setTipNode(tips: Tips, el: HTMLDivElement | null): void {
  tips.off?.();
  tips.off = null;
  tips.node = el;
  if (!el) return;
  const enter = () => clearTimeout(tips.hideTimer);
  const leave = () => hideTipSoon(tips);
  const focusOut = (event: FocusEvent) => {
    const next = nodeOf(event.relatedTarget);
    if (!el.contains(next) && next !== tips.current) hideTipSoon(tips);
  };
  el.addEventListener('mouseenter', enter);
  el.addEventListener('mouseleave', leave);
  el.addEventListener('focusout', focusOut);
  tips.off = () => {
    el.removeEventListener('mouseenter', enter);
    el.removeEventListener('mouseleave', leave);
    el.removeEventListener('focusout', focusOut);
  };
}

type On = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (event: HTMLElementEventMap[K]) => void) => void;

/** In the column of a compact sidebar a button with a list opens that, whose head has the name. */
const opensList = (tab: HTMLElement): boolean => tab.matches('#sidebar.collapsed .sidebar-lists .sidebar-tab');

function listenToTab(tips: Tips, tab: HTMLElement, on: On): void {
  on(tab, 'mouseenter', () => {
    clearTimeout(tips.hideTimer);
    if (opensList(tab)) {
      if (tips.current) hideTip(tips);
      return;
    }
    if (tips.current === tab) return;
    // Already reading tooltips along the strip: the next one shows at once.
    if (tips.current) {
      showTip(tips, tab);
      return;
    }
    clearTimeout(tips.showTimer);
    tips.showTimer = setTimeout(() => showTip(tips, tab), SHOW_AFTER_MS);
  });
  on(tab, 'mouseleave', () => {
    clearTimeout(tips.showTimer);
    if (tips.current) hideTipSoon(tips);
  });
  // The click opens the tab; its tooltip would only cover what opens.
  on(tab, 'click', () => hideTip(tips));
  // Keyboard focus shows the name too (and reaches the window button with Tab).
  on(tab, 'focus', () => {
    if (tab.matches(':focus-visible')) showTip(tips, tab);
  });
  on(tab, 'blur', (event) => {
    if (!tips.node?.contains(nodeOf(event.relatedTarget))) hideTipSoon(tips);
  });
}

/** The strip's tabs, heard where they are; returns the removal. */
function listenToStrip(tips: Tips, strip: HTMLElement): () => void {
  const removers: (() => void)[] = [];
  const on: On = (el, type, fn) => {
    el.addEventListener(type, fn);
    removers.push(() => el.removeEventListener(type, fn));
  };
  // The session map has its button over the lists, and a window as they do.
  const mapButton = strip.ownerDocument.getElementById('session-map-btn');
  for (const tab of [...strip.querySelectorAll<HTMLElement>('.sidebar-tab[data-tip]'), mapButton]) if (tab) listenToTab(tips, tab, on);
  return () => {
    for (const remove of removers) remove();
  };
}

function openWindowOf(kind: string): void {
  if (kind === 'session-map') void window.api.openProjectWindow(EVERY_PROJECT, MAP_TAB);
  else void window.api.openToolWindow(kind);
}

/** The button that opens the tab's page in a window of its own. */
function WindowButton({ label, kind, hide }: Readonly<{ label: string; kind: string; hide: () => void }>) {
  return (
    <button
      type="button"
      className="sidebar-tip-window"
      title="Open in a window of its own"
      aria-label={`Open ${label} in a window of its own`}
      onClick={(event) => {
        event.stopPropagation();
        hide();
        openWindowOf(kind);
      }}
    >
      {svgElements(ICONS.popOut(13))}
    </button>
  );
}

export function SidebarTips({ strip }: { strip: HTMLElement }) {
  const [state, setState] = useState<TipState>({ hidden: true, named: false, label: '', kind: null, body: document.body, left: null, top: null });
  const [tips] = useState<Tips>(() => ({ current: null, node: null, off: null, showTimer: undefined, hideTimer: undefined, setState }));
  const hide = () => hideTip(tips);
  const tipRef = useCallback((el: HTMLDivElement | null) => setTipNode(tips, el), [tips]);

  useLayoutEffect(() => listenToStrip(tips, strip), [tips, strip]);

  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && tips.current) hide();
  });
  useGlobalEvent('window', 'blur', hide);
  useGlobalEvent('window', 'resize', hide);

  const { kind } = state;
  const style = state.left === null || state.top === null ? undefined : { left: `${state.left}px`, top: `${state.top}px` };
  return createPortal(
    <div className={kind ? 'sidebar-tip with-action' : 'sidebar-tip'} role="tooltip" id={state.named ? TIP_ID : undefined} hidden={state.hidden} style={style} ref={tipRef}>
      {state.named && <span className="sidebar-tip-label">{state.label}</span>}
      {state.named && kind && <WindowButton label={state.label} kind={kind} hide={hide} />}
    </div>,
    state.body,
  );
}

/** What sidebar-tips.js did as it ran: the tooltip, in a page with the sidebar's strip. */
export function startSidebarTips(): boolean {
  const strip = document.getElementById('sidebar-tabs');
  if (!strip) return false;
  mountIsland(document.createElement('div'), <SidebarTips strip={strip} />, { sync: true });
  return true;
}
