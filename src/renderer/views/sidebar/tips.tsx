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
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { ICONS } from '../../ui/icons';
import { svgElements } from '../../ui/Icon';
import { useGlobalEvent } from './owner-document';
import { nodeOf } from '../../ui/event-target';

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

export function SidebarTips({ strip }: { strip: HTMLElement }) {
  const [state, setState] = useState<TipState>({ hidden: true, named: false, label: '', kind: null, body: document.body, left: null, top: null });
  const tip = useRef<HTMLDivElement | null>(null);
  const tipOff = useRef<(() => void) | null>(null);
  const current = useRef<HTMLElement | null>(null);
  const showTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const place = (tab: HTMLElement) => {
    // The window the tab is in: the main one, or the sidebar's own.
    const view = tab.ownerDocument?.defaultView || window;
    const rect = tab.getBoundingClientRect();
    const width = tip.current?.offsetWidth ?? 0;
    const left = Math.max(6, Math.min(rect.left + rect.width / 2 - width / 2, view.innerWidth - width - 6));
    flushSync(() => setState((now) => ({ ...now, left: Math.round(left), top: Math.round(rect.bottom + 6) })));
  };

  const hide = () => {
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
    current.current?.removeAttribute('aria-describedby');
    current.current = null;
    flushSync(() => setState((now) => ({ ...now, hidden: true })));
  };

  const hideSoon = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(hide, HIDE_AFTER_MS);
  };

  const show = (tab: HTMLElement) => {
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
    current.current = tab;
    tab.setAttribute('aria-describedby', TIP_ID);
    const body = tab.ownerDocument?.body || document.body;
    flushSync(() => setState((now) => ({ ...now, hidden: false, named: true, label: tab.dataset.tip || '', kind: tab.dataset.window || null, body })));
    place(tab);
  };

  // Latest handlers for the strip's listeners, added once.
  const handlers = useRef({ show, hide, hideSoon });
  handlers.current = { show, hide, hideSoon };

  // The tooltip's own native listeners, as the legacy element had (mouseenter,
  // mouseleave, focusout): on each node React makes for it (a new one when it
  // goes to the other window's body).
  const tipRef = useCallback((el: HTMLDivElement | null) => {
    tipOff.current?.();
    tipOff.current = null;
    tip.current = el;
    if (!el) return;
    const enter = () => clearTimeout(hideTimer.current);
    const leave = () => handlers.current.hideSoon();
    const focusOut = (event: FocusEvent) => {
      const next = nodeOf(event.relatedTarget);
      if (!el.contains(next) && next !== current.current) handlers.current.hideSoon();
    };
    el.addEventListener('mouseenter', enter);
    el.addEventListener('mouseleave', leave);
    el.addEventListener('focusout', focusOut);
    tipOff.current = () => {
      el.removeEventListener('mouseenter', enter);
      el.removeEventListener('mouseleave', leave);
      el.removeEventListener('focusout', focusOut);
    };
  }, []);

  useLayoutEffect(() => {
    const removers: (() => void)[] = [];
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (event: HTMLElementEventMap[K]) => void) => {
      el.addEventListener(type, fn);
      removers.push(() => el.removeEventListener(type, fn));
    };
    for (const tab of Array.from(strip.querySelectorAll<HTMLElement>('.sidebar-tab[data-tip]'))) {
      on(tab, 'mouseenter', () => {
        clearTimeout(hideTimer.current);
        if (current.current === tab) return;
        // Already reading tooltips along the strip: the next one shows at once.
        if (current.current) { handlers.current.show(tab); return; }
        clearTimeout(showTimer.current);
        showTimer.current = setTimeout(() => handlers.current.show(tab), SHOW_AFTER_MS);
      });
      on(tab, 'mouseleave', () => {
        clearTimeout(showTimer.current);
        if (current.current) handlers.current.hideSoon();
      });
      // The click opens the tab; its tooltip would only cover what opens.
      on(tab, 'click', () => handlers.current.hide());
      // Keyboard focus shows the name too (and reaches the window button with Tab).
      on(tab, 'focus', () => { if (tab.matches(':focus-visible')) handlers.current.show(tab); });
      on(tab, 'blur', (event) => {
        if (!tip.current?.contains(nodeOf(event.relatedTarget))) handlers.current.hideSoon();
      });
    }
    return () => { for (const remove of removers) remove(); };
  }, [strip]);

  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => { if (event.key === 'Escape' && current.current) hide(); });
  useGlobalEvent('window', 'blur', hide);
  useGlobalEvent('window', 'resize', hide);

  const { kind } = state;
  const style = state.left === null || state.top === null ? undefined : { left: `${state.left}px`, top: `${state.top}px` };
  return createPortal(
    <div
      className={kind ? 'sidebar-tip with-action' : 'sidebar-tip'}
      role="tooltip"
      id={state.named ? TIP_ID : undefined}
      hidden={state.hidden}
      style={style}
      ref={tipRef}
    >
      {state.named && <span className="sidebar-tip-label">{state.label}</span>}
      {state.named && kind && (
        <button
          type="button"
          className="sidebar-tip-window"
          title="Open in a window of its own"
          aria-label={`Open ${state.label} in a window of its own`}
          onClick={(event) => {
            event.stopPropagation();
            hide();
            void window.api.openToolWindow(kind);
          }}
        >
          {svgElements(ICONS.popOut(13))}
        </button>
      )}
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
