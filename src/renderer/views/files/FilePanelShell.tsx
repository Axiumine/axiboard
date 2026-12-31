// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skeleton of the session file panel (legacy file-panel.js initFilePanel,
// createProjectBrowser, addMcpToggle, addProjectBrowserToggle): the split beside
// the terminals, the resize handle, the panel with its project browser, the
// workspace holding every session's file tabs and the diff view, and the two
// controls it adds to the terminal header. file-panel.ts keeps the state and
// mounts this into #terminal-split (and the header controls through a portal)
// each time something it shows changes.
//
// What stays imperative lives in slots this renders and never fills: each
// session's `.file-panel-session` (its EditorTabs), `#file-panel-body` (the
// diff's CodeMirror merge view) and the panel's width, which the resize drag
// and showPanel write on the element itself.
import { createPortal } from 'react-dom';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { FilePanelBrowserTree } from './FilePanelBrowserTree';
import type { BrowserTreeHandlers, BrowserTreeModel } from './FilePanelBrowserTree';

/** A session's slot for its file tabs; `display` is what shows it. */
export interface SessionHost {
  id: number;
  display: 'flex' | 'none';
}

/** What the diff view shows. */
export interface DiffShell {
  title: string;
  path: string;
  toggleText: string;
  toggleTitle: string;
  /** The Accept and Reject buttons, once a diff waiting for an answer was drawn (they stay, hidden, after it is answered). */
  answers: { accept(): void; reject(): void } | null;
  actionsDisplay: 'flex' | 'none';
}

/** The project browser. */
export interface BrowserShell {
  display: 'flex' | 'none';
  root: string;
  rootTitle: string | undefined;
  /** The rows, drawn under a new `key` each time the browser is drawn. */
  tree: { key: number; model: BrowserTreeModel; handlers: BrowserTreeHandlers } | null;
}

/** Everything the skeleton shows. */
export interface ShellModel {
  open: boolean;
  handleDisplay: 'block' | 'none' | undefined;
  browserOnly: boolean;
  workspaceDisplay: 'flex' | 'none' | undefined;
  viewerDisplay: 'flex' | 'none';
  diffDisplay: 'flex' | 'none';
  browser: BrowserShell;
  diff: DiffShell;
  hosts: SessionHost[];
}

/** The header's two controls. */
export interface HeaderModel {
  mcpDisplay: '' | 'none';
  explorerOn: boolean;
}

/** The elements the controller drives itself, and what the user does in the skeleton. */
export interface ShellHooks {
  panel: (el: HTMLElement | null) => void;
  handle: (el: HTMLElement | null) => void;
  diffBody: (el: HTMLElement | null) => void;
  diffToolbar: (el: HTMLElement | null) => void;
  host: (host: SessionHost, el: HTMLElement | null) => void;
  onResizeDown: (event: ReactMouseEvent<HTMLElement>) => void;
  onRefresh: () => void;
  onToggleDiffMode: () => void;
  onSaveDiff: () => void;
  onCloseDiff: () => void;
}

const SAVE_ICON =
  '<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 448 512" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M433.941 129.941l-83.882-83.882A48 48 0 0 0 316.118 32H48C21.49 32 0 53.49 0 80v352c0 26.51 21.49 48 48 48h352c26.51 0 48-21.49 48-48V163.882a48 48 0 0 0-14.059-33.941zM272 80v80H144V80h128zm122 352H54a6 6 0 0 1-6-6V86a6 6 0 0 1 6-6h42v104c0 13.255 10.745 24 24 24h176c13.255 0 24-10.745 24-24V83.882l78.243 78.243a6 6 0 0 1 1.757 4.243V426a6 6 0 0 1-6 6zM224 232c-48.523 0-88 39.477-88 88s39.477 88 88 88 88-39.477 88-88-39.477-88-88-88zm0 128c-22.056 0-40-17.944-40-40s17.944-40 40-40 40 17.944 40 40-17.944 40-40 40z"></path></svg>';
const CLOSE_ICON =
  '<svg stroke="currentColor" fill="currentColor" stroke-width="0" viewBox="0 0 512 512" width="14" height="14" xmlns="http://www.w3.org/2000/svg"><path d="M400 145.49 366.51 112 256 222.51 145.49 112 112 145.49 222.51 256 112 366.51 145.49 400 256 289.49 366.51 400 400 366.51 289.49 256 400 145.49z"></path></svg>';
const REFRESH_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6v5h-5"/><path d="M4 18v-5h5"/><path d="M18.5 9A7 7 0 0 0 6 6.5L4 9m16 6-2 2.5A7 7 0 0 1 5.5 15"/></svg>';

function ProjectBrowser({ browser, hooks }: Readonly<{ browser: BrowserShell; hooks: ShellHooks }>): ReactElement {
  return (
    <div id="project-file-browser" style={{ display: browser.display }}>
      <div id="project-file-browser-header">
        <span id="project-file-browser-root" title={browser.rootTitle}>
          {browser.root}
        </span>
        <button id="project-file-browser-refresh" title="Refresh project files" aria-label="Refresh project files" onClick={() => hooks.onRefresh()} dangerouslySetInnerHTML={{ __html: REFRESH_ICON }} />
      </div>
      <div id="project-file-browser-tree">{browser.tree && <FilePanelBrowserTree key={browser.tree.key} model={browser.tree.model} handlers={browser.tree.handlers} />}</div>
    </div>
  );
}

function DiffView({ model, hooks }: Readonly<{ model: ShellModel; hooks: ShellHooks }>): ReactElement {
  const { diff } = model;
  return (
    <div id="file-panel-diff" style={{ display: model.diffDisplay }}>
      <div className="viewer-toolbar" ref={hooks.diffToolbar}>
        <div className="viewer-toolbar-info">
          <span className="viewer-toolbar-title" id="diff-title">
            {diff.title}
          </span>
          <span className="viewer-toolbar-path" id="diff-path">
            {diff.path}
          </span>
        </div>
        <div className="viewer-toolbar-controls">
          <button className="fp-toolbar-btn" title={diff.toggleTitle} onClick={() => hooks.onToggleDiffMode()}>
            {diff.toggleText}
          </button>
          <button className="fp-toolbar-btn fp-save-btn fp-icon-btn" title="Save changes" onClick={() => hooks.onSaveDiff()} dangerouslySetInnerHTML={{ __html: SAVE_ICON }} />
          <button className="fp-toolbar-btn fp-close-btn fp-icon-btn" title="Close diff" onClick={() => hooks.onCloseDiff()} dangerouslySetInnerHTML={{ __html: CLOSE_ICON }} />
        </div>
      </div>
      <div id="file-panel-body" ref={hooks.diffBody} />
      <div id="file-panel-actions" style={{ display: diff.actionsDisplay }}>
        {diff.answers && (
          <>
            <button className="file-panel-accept-btn" onClick={() => diff.answers?.accept()}>
              Accept
            </button>
            <button className="file-panel-reject-btn" onClick={() => diff.answers?.reject()}>
              Reject
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** What goes in #terminal-split after the terminals: the resize handle and the panel. */
export function FilePanelShell({ model, hooks }: Readonly<{ model: ShellModel; hooks: ShellHooks }>): ReactElement {
  return (
    <>
      <div id="file-panel-resize-handle" ref={hooks.handle} style={model.handleDisplay ? { display: model.handleDisplay } : undefined} onMouseDown={hooks.onResizeDown} />
      <div id="file-panel" className={model.open ? 'open' : undefined} ref={hooks.panel}>
        <div id="file-panel-content" className={model.browserOnly ? 'browser-only' : undefined}>
          <ProjectBrowser browser={model.browser} hooks={hooks} />
          <div id="file-panel-workspace" style={model.workspaceDisplay ? { display: model.workspaceDisplay } : undefined}>
            <div id="file-panel-viewer" style={{ display: model.viewerDisplay }}>
              {model.hosts.map((host) => (
                <div key={host.id} className="file-panel-session" style={{ display: host.display }} ref={(el) => hooks.host(host, el)} />
              ))}
            </div>
            <DiffView model={model} hooks={hooks} />
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * The IDE Emulation indicator and the project browser button, rendered into the
 * terminal header's controls (the page's own element) through a portal. The
 * controller puts them before the stop button once they exist.
 */
export function HeaderControls({ controls, model, icon, onToggle, refs }: { controls: HTMLElement; model: HeaderModel; icon: string; onToggle: () => void; refs: { toggle: (el: HTMLElement | null) => void; mcp: (el: HTMLElement | null) => void } }): ReactElement {
  return createPortal(
    <>
      <button id="project-files-btn" className={model.explorerOn ? 'active' : undefined} title="Browse project files" aria-label="Browse project files" aria-pressed={model.explorerOn ? 'true' : 'false'} ref={refs.toggle} onClick={onToggle} dangerouslySetInnerHTML={{ __html: icon }} />
      <span className="mcp-toggle enabled" title="IDE Emulation is active. Go to Global Settings to disable." style={{ display: model.mcpDisplay }} ref={refs.mcp}>
        IDE Emulation
      </span>
    </>,
    controls,
  );
}

/** A session's slot for its file tabs, when the skeleton is not there to hold it. */
export function SessionSlot({ onEl }: Readonly<{ onEl: (el: HTMLElement | null) => void }>): ReactElement {
  return <div className="file-panel-session" style={{ display: 'none' }} ref={onEl} />;
}
