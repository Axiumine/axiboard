// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Detach the sidebar into a window of its own, and put it back (R21) ---
// The button beside "Hide sidebar" moves the sidebar into a floating window
// (main process: sidebar-window.ts); there the same button, or closing the
// window, brings it back. Its elements move as they are, so the lists, their
// scroll and every handler stay (the React roots inside it keep their nodes and
// listeners). The main window keeps a thin rail in the sidebar's place. A
// sidebar left detached opens detached again at the next start.
//
// The buttons and the rail are React (one root, portals into the tab strip and
// the app container); the other window's page is sidebar-page.ts; the page
// across the two windows is two-windows.ts (the global sidebarBridge).
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { closeContextMenu } from '../../ui/context-menu';
import { closeSessionsViewPopover } from '../sessions-tab/sessions-tab';
import { projectHelpers } from '../projects/helpers-island';
import { closeTaskPopover } from '../task-runner/task-runner';
import { ICONS } from '../../ui/icons';
import { svgElements } from '../../ui/Icon';
import { buildSidebarPage, keepScroll } from './sidebar-page';
import type { SidebarPage } from './sidebar-page';
import type { SidebarBridge } from './two-windows';

const FRAME_NAME = 'axiboard-sidebar'; // sidebar-window.ts
const DETACHED_KEY = 'sidebarDetached';

const DETACH_LABEL = 'Detach sidebar into its own window';
const ATTACH_LABEL = 'Attach the sidebar to the main window';
const PIN_LABEL = 'Keep above other windows';
const PINNED_LABEL = 'Kept above other windows: click to let it go behind them';

export interface UndockState {
  /** The sidebar is in its own window. */
  detached: boolean;
  /** Kept above other windows, as last read or set; null before the first answer. */
  onTop: boolean | null;
}

/** The sidebar's place in the windows, and the moves between them. */
export class SidebarUndock {
  private state: UndockState = { detached: false, onTop: null };
  private readonly watchers = new Set<() => void>();
  private opening = false;
  private page: SidebarPage | null = null;

  private readonly bridge: SidebarBridge;
  readonly sidebar: HTMLElement;
  readonly handle: HTMLElement;

  constructor(bridge: SidebarBridge, sidebar: HTMLElement, handle: HTMLElement) {
    this.bridge = bridge;
    this.sidebar = sidebar;
    this.handle = handle;
  }

  get current(): UndockState { return this.state; }

  subscribe = (watcher: () => void): (() => void) => {
    this.watchers.add(watcher);
    return () => { this.watchers.delete(watcher); };
  };

  private set(change: Partial<UndockState>): void {
    this.state = { ...this.state, ...change };
    // The buttons change at once, as the legacy ones did.
    flushSync(() => { for (const watcher of [...this.watchers]) watcher(); });
  }

  /** Menus open over the sidebar would stay behind in the window it leaves. */
  private closeMenus(): void {
    closeContextMenu();
    closeTaskPopover();
    closeSessionsViewPopover();
    projectHelpers().hideSessionHoverPreview();
  }

  /** The main area changed width: the terminals fit it. */
  private refit(): void {
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  private showState(detached: boolean): void {
    document.body.classList.toggle('sidebar-detached', detached);
    this.set({ detached });
  }

  showPin = (onTop: unknown): void => { this.set({ onTop: !!onTop }); };

  private stopCopying(): void {
    this.page?.stop();
    this.page = null;
  }

  isHere(): boolean {
    return this.sidebar.ownerDocument === document;
  }

  async detach(): Promise<void> {
    if (this.bridge.window()) { void window.api.focusSidebarWindow(); return; }
    if (this.opening) return;
    this.opening = true;
    try {
      const other = this.bridge.openWindow(FRAME_NAME);
      if (!other) return;
      this.page = buildSidebarPage(other.document);
      await this.page.ready;
      if (other.closed) { this.stopCopying(); return; }
      this.closeMenus();
      this.sidebar.classList.remove('collapsed');
      keepScroll(this.sidebar, () => other.document.getElementById('app-container')?.appendChild(this.sidebar));
      this.bridge.attach(other);
      // Closed behind the page's back: the sidebar comes home before its window goes.
      other.addEventListener('pagehide', () => this.attach({ remember: false }));
      this.showState(true);
      try { localStorage.setItem(DETACHED_KEY, '1'); } catch { /* storage off */ }
      window.api.getSidebarWindowOnTop().then(this.showPin).catch(() => {});
      this.refit();
    } finally {
      this.opening = false;
    }
  }

  /** Back into the main window. `remember`: the next start opens it here too. */
  attach({ remember = true }: { remember?: boolean } = {}): void {
    if (!this.sidebar.ownerDocument || this.isHere()) return;
    this.closeMenus();
    this.stopCopying();
    this.bridge.detach();
    keepScroll(this.sidebar, () => this.handle.before(this.sidebar));
    this.showState(false);
    if (remember) { try { localStorage.removeItem(DETACHED_KEY); } catch { /* storage off */ } }
    void window.api.closeSidebarWindow();
    this.refit();
  }

  toggle(): void {
    if (this.isHere()) void this.detach();
    else this.attach();
  }

  async togglePin(): Promise<void> {
    this.showPin(await window.api.setSidebarWindowOnTop(!this.state.onTop));
  }

  /** The window asks to close: the sidebar comes back first. */
  closeRequested = (): void => {
    // Closed before the sidebar had moved into it: nothing to bring back.
    if (this.isHere()) void window.api.closeSidebarWindow();
    else this.attach();
  };
}

function WindowButton({ id, icon, label, on, pressed, onClick, buttonRef }: {
  id: string;
  icon: string;
  label: string;
  on?: boolean;
  pressed?: boolean | null;
  onClick(): void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      type="button"
      id={id}
      className={on ? 'sidebar-window-btn on' : 'sidebar-window-btn'}
      title={label}
      aria-label={label}
      aria-pressed={pressed === null || pressed === undefined ? undefined : String(pressed) as 'true' | 'false'}
      onClick={onClick}
      ref={buttonRef}
    >
      {svgElements(icon)}
    </button>
  );
}

/** The pin and the detach/attach button, before "Hide sidebar"; the rail, before the sidebar. */
export function SidebarUndockControls({ undock, collapseButton, strip, railHost }: { undock: SidebarUndock; collapseButton: HTMLElement; strip: Element | null; railHost: Element | null }) {
  const state = useSyncExternalStore(undock.subscribe, () => undock.current);
  const pin = useRef<HTMLButtonElement | null>(null);
  const toggle = useRef<HTMLButtonElement | null>(null);
  const rail = useRef<HTMLDivElement | null>(null);
  // Placed once where the legacy script put them: the portals append at the end.
  useLayoutEffect(() => {
    if (pin.current && toggle.current) collapseButton.before(pin.current, toggle.current);
    if (rail.current) undock.sidebar.before(rail.current);
  }, [collapseButton, undock]);
  const pinned = !!state.onTop;
  return (
    <>
      {strip && createPortal(
        <>
          <WindowButton
            id="sidebar-pin-btn"
            icon={ICONS.pin(15)}
            label={pinned ? PINNED_LABEL : PIN_LABEL}
            on={pinned}
            pressed={state.onTop === null ? null : pinned}
            onClick={() => { void undock.togglePin(); }}
            buttonRef={(el) => { pin.current = el; }}
          />
          <WindowButton
            id="sidebar-detach-btn"
            icon={state.detached ? ICONS.popIn(16) : ICONS.popOut(16)}
            label={state.detached ? ATTACH_LABEL : DETACH_LABEL}
            onClick={() => undock.toggle()}
            buttonRef={(el) => { toggle.current = el; }}
          />
        </>,
        strip,
      )}
      {railHost && createPortal(
        <div id="sidebar-dock-rail" ref={rail}>
          <WindowButton id="sidebar-attach-btn" icon={ICONS.popIn(18)} label="Attach the sidebar to this window" onClick={() => undock.attach()} />
          <WindowButton id="sidebar-show-btn" icon={ICONS.popOut(16)} label="Show the sidebar window" onClick={() => { void window.api.focusSidebarWindow(); }} />
        </div>,
        railHost,
      )}
    </>
  );
}

let installed: SidebarUndock | null = null;

/** The page's undock controller, once started (tests, the README's checks). */
export function sidebarUndock(): SidebarUndock | null {
  return installed;
}

/**
 * What sidebar-undock.js did as it ran, the last script of index.html: the
 * buttons, the rail and the detach a previous run left (the openers' reveal: views/sidebar/reveal.ts).
 */
export function startSidebarUndock(bridge: SidebarBridge | null): SidebarUndock | null {
  if (!bridge) return null;
  const sidebar = document.getElementById('sidebar');
  const handle = document.getElementById('sidebar-resize-handle');
  const collapseButton = document.getElementById('sidebar-collapse-btn');
  if (!sidebar || !handle || !collapseButton) return null;
  const undock = new SidebarUndock(bridge, sidebar, handle);
  installed = undock;
  mountIsland(document.createElement('div'), <SidebarUndockControls undock={undock} collapseButton={collapseButton} strip={collapseButton.parentElement} railHost={sidebar.parentElement} />, { sync: true });
  // Heard for the page's life, as the legacy script did (not tied to a render).
  window.api.onSidebarWindowCloseRequested(undock.closeRequested);
  let wasDetached = false;
  try { wasDetached = localStorage.getItem(DETACHED_KEY) === '1'; } catch { /* storage off */ }
  if (wasDetached) void undock.detach();
  return undock;
}
