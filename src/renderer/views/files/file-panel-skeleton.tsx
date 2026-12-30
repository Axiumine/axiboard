// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The elements of the session file panel: its skeleton (FilePanelShell.tsx)
// beside the terminals, the header's two controls, each session's slot, showing
// and hiding the panel, and its resize handle. Change the model, then
// paintShell() / paintHeader().
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { dragSize } from '../../ui/Splitter';
import { ICONS } from '../../ui/icons';
import { present } from '../../../common/present';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { FilePanelShell, HeaderControls, SessionSlot } from './FilePanelShell';
import type { HeaderModel, SessionHost, ShellHooks, ShellModel } from './FilePanelShell';
import { PANEL_WIDTH_KEY, calls, currentPanel, defaultPanelWidth, diffMode, filePanelState, getSessionState } from './file-panel-store';
import type { SessionState } from './file-panel-types';

const MIN_PANEL_WIDTH = 280;

interface View {
  shell: ShellModel;
  header: HeaderModel;
  /** The split beside the terminals, where the skeleton is drawn; null before initFilePanel(). */
  split: HTMLElement | null;
  /** The page's #terminal-area, where the split is drawn (through a portal); null before initFilePanel(). */
  area: HTMLElement | null;
  /** The React root's element of the split, outside the page. */
  splitRoot: HTMLElement | null;
  /** The elements the skeleton gives back, driven by the panel (their width, drag, merge view). */
  panel: HTMLElement | null;
  handle: HTMLElement | null;
  diffToolbar: HTMLElement | null;
  diffBody: (HTMLElement & { _cmSearchBar?: unknown; _cmGotoLine?: unknown }) | null;
  /** The terminal header's controls (the page's element), where the indicator and the browser button go. */
  controls: HTMLElement | null;
  stage: HTMLElement | null;
  mcp: HTMLElement | null;
  toggle: HTMLElement | null;
  /** Counts the draws of the browser: each one mounts a new tree, as the legacy one was emptied and rebuilt. */
  browserDraws: number;
}

function initialShell(): ShellModel {
  return {
    open: false,
    handleDisplay: undefined,
    browserOnly: false,
    workspaceDisplay: undefined,
    viewerDisplay: 'none',
    diffDisplay: 'none',
    browser: { display: 'none', root: '', rootTitle: undefined, tree: null },
    diff: { title: '', path: '', toggleText: '', toggleTitle: '', answers: null, actionsDisplay: 'none' },
    hosts: [],
  };
}

function emptyView(): View {
  return {
    shell: initialShell(),
    header: { mcpDisplay: 'none', explorerOn: false },
    split: null,
    area: null,
    splitRoot: null,
    panel: null,
    handle: null,
    diffToolbar: null,
    diffBody: null,
    controls: null,
    stage: null,
    mcp: null,
    toggle: null,
    browserDraws: 0,
  };
}

export const view: View = emptyView();

/** Each session's slot for its file tabs, by its element. */
const sessionHosts = new Map<HTMLElement, SessionHost>();
let sessionHostCount = 0;

export function resetSkeleton(): void {
  Object.assign(view, emptyView());
  sessionHosts.clear();
}

/** What the elements the skeleton gives back are called for (stable: React calls them only when they change). */
const shellHooks: ShellHooks = {
  panel: (el) => {
    view.panel = el;
  },
  handle: (el) => {
    view.handle = el;
  },
  diffBody: (el) => {
    view.diffBody = el;
  },
  diffToolbar: (el) => {
    view.diffToolbar = el;
  },
  host: (host, el) => {
    for (const [known, record] of sessionHosts) if (record === host && known !== el) sessionHosts.delete(known);
    if (el) sessionHosts.set(el, host);
  },
  onResizeDown: (event) => {
    startPanelResize(event.nativeEvent);
  },
  onRefresh: () => {
    calls().refreshBrowser();
  },
  onToggleDiffMode: () => {
    calls().toggleDiffMode();
  },
  onSaveDiff: () => {
    void calls().saveDiff();
  },
  onCloseDiff: () => {
    calls().close();
  },
};

/** Draw the skeleton as the model says (nothing before initFilePanel). */
export function paintShell(): void {
  const { area, splitRoot, shell } = view;
  if (!area || !splitRoot) return;
  // The diff mode button says what it switches to.
  const inline = diffMode() === 'inline';
  shell.diff.toggleText = inline ? 'Side-by-Side' : 'Inline';
  shell.diff.toggleTitle = inline ? 'Switch to side-by-side diff' : 'Switch to inline diff';
  // The split is drawn at the end of #terminal-area; the terminals are put first in it (buildSplit).
  mountIsland(
    splitRoot,
    createPortal(
      <div
        id="terminal-split"
        ref={(el) => {
          if (el) view.split = el;
        }}
      >
        <FilePanelShell model={shell} hooks={shellHooks} />
      </div>,
      area,
    ),
    { sync: true },
  );
}

/** The split holds the terminals, then what the skeleton draws. */
export function buildSplit(terminalArea: HTMLElement, terminalsEl: HTMLElement): void {
  view.shell = initialShell();
  sessionHosts.clear();
  view.area = terminalArea;
  view.splitRoot = document.createElement('div');
  paintShell();
  terminalArea.removeChild(terminalsEl);
  view.split?.prepend(terminalsEl, ...terminalArea.querySelectorAll(':scope > #chat-view')); // Chat keeps the panel
}

/** Draw the header's two controls (nothing without the header). */
export function paintHeader(): void {
  const { controls, stage, header } = view;
  if (!controls || !stage) return;
  mountIsland(
    stage,
    <HeaderControls
      controls={controls}
      model={header}
      // A folder opened in the app (action-icons.js: folderSearch).
      icon={ICONS.folderSearch(16)}
      onToggle={calls().toggleBrowser}
      refs={{
        toggle: (el) => {
          view.toggle = el;
        },
        mcp: (el) => {
          view.mcp = el;
        },
      }}
    />,
    { sync: true },
  );
}

/** The IDE Emulation indicator and the browser button go in the terminal header, before its stop button. */
export function addHeaderControls(): void {
  const controls = document.getElementById('terminal-header-controls');
  if (!controls) return;
  view.controls = controls;
  view.stage = document.createElement('div');
  view.header = { mcpDisplay: 'none', explorerOn: false };
  paintHeader();

  // The IDE Emulation mark goes before the stop button (at the end without one), the browser button before the mark.
  let before = document.getElementById('terminal-stop-btn');
  for (const control of [view.mcp, view.toggle]) {
    if (!control) continue;
    controls.insertBefore(control, before);
    before = control;
  }
}

// ── Session slots ──────────────────────────────────────────────────

/** A session's slot for its file tabs, put in the skeleton (a slot of its own before there is one). */
export function newSessionHost(): HTMLElement {
  const record: SessionHost = { id: ++sessionHostCount, display: 'none' };
  if (view.split) {
    view.shell.hosts = [...view.shell.hosts, record];
    paintShell();
    for (const [el, known] of sessionHosts) if (known === record) return el;
  }
  const slot: { el: HTMLElement | null } = { el: null };
  mountIsland(
    document.createElement('div'),
    <SessionSlot
      onEl={(el) => {
        if (el) slot.el = el;
      }}
    />,
    { sync: true },
  );
  if (!slot.el) throw new Error('file panel: a session slot did not render');
  return slot.el;
}

/** What shows a session's slot, drawn at the next paint. */
export function setHostDisplay(host: HTMLElement | null, display: 'flex' | 'none'): void {
  const record = host ? sessionHosts.get(host) : undefined;
  if (record) record.display = display;
}

/** The slot goes with its session. */
export function removeSessionHost(host: HTMLElement | null): void {
  const record = host ? sessionHosts.get(host) : undefined;
  if (!host || !record) return;
  view.shell.hosts = view.shell.hosts.filter((known) => known !== record);
  paintShell();
}

// ── Panel show/hide ────────────────────────────────────────────────

export function showPanel(state: SessionState): void {
  if (!view.panel) return;
  view.shell.open = true;
  view.shell.handleDisplay = 'block';
  paintShell();
  // The width is the element's own: the resize drag writes it too.
  present(view.panel, 'file panel').style.width = `${state.panelWidth || defaultPanelWidth()}px`;
  refitActiveTerminal();
}

export function hidePanel(): void {
  if (!view.panel) return;
  view.shell.open = false;
  view.shell.handleDisplay = 'none';
  paintShell();
  present(view.panel, 'file panel').style.width = '0';
  refitActiveTerminal();
}

export function updateMcpIndicator(): void {
  const current = currentPanel.sessionId;
  const state = current ? filePanelState.get(current) : undefined;
  view.header.mcpDisplay = state?.mcpActive ? '' : 'none';
  paintHeader();
}

export function updateProjectBrowserToggle(): void {
  const current = currentPanel.sessionId;
  const state = current ? filePanelState.get(current) : null;
  view.header.explorerOn = !!state?.explorerVisible;
  paintHeader();
}

// ── Resize handle ──────────────────────────────────────────────────

/** The panel's new width is kept, for its session and for the next ones. */
function keepPanelWidth(): void {
  const w = present(view.panel, 'file panel').offsetWidth;
  localStorage.setItem(PANEL_WIDTH_KEY, String(w));
  if (currentPanel.sessionId) getSessionState(currentPanel.sessionId).panelWidth = w;
  refitActiveTerminal();
}

/** The resize handle pressed: the panel follows the pointer until it is released. */
function startPanelResize(e: MouseEvent): void {
  const handle = view.handle;
  if (!handle) return;
  e.preventDefault();
  const startX = e.clientX;
  const startWidth = present(view.panel, 'file panel').offsetWidth;

  const onMouseMove = (move: MouseEvent): void => {
    // The panel is after the handle: it grows as the pointer goes left (ui/Splitter's math).
    present(view.panel, 'file panel').style.width = `${dragSize({ size: startWidth, x: startX }, move.clientX, { min: MIN_PANEL_WIDTH })}px`;
  };

  // What stops listening to the pointer once it is released.
  const stops: (() => void)[] = [];
  const onMouseUp = (): void => {
    handle.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    for (const stop of stops) stop();
    keepPanelWidth();
  };

  handle.classList.add('dragging');
  document.body.style.cursor = 'col-resize';
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a CSS property that stops text selection, not a user name or a secret
  document.body.style.userSelect = 'none';
  stops.push(
    listenOnBothWindows('document', 'mousemove', onMouseMove),
    listenOnBothWindows('document', 'mouseup', () => {
      onMouseUp();
    }),
  );
}

// ── Terminal refit ─────────────────────────────────────────────────

export function refitActiveTerminal(): void {
  requestAnimationFrame(() => {
    if (!currentPanel.sessionId) return;
    const fitAddon = calls().page.terminalOf(currentPanel.sessionId);
    if (!fitAddon) return;
    try {
      fitAddon.fit();
    } catch {
      /* a terminal that is not shown cannot be fitted */
    }
  });
}
