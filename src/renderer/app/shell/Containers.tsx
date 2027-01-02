// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main page's containers: the markup index.html held inside <body> (#app-container with the sidebar, the
// main area and its viewers, #update-toast and #status-bar), rendered by React (R22a). Same elements, attributes, text
// and whitespace text nodes as the markup had (the whitespace is kept as explicit string children: the scripts that
// read the page, and the tests that snapshot it, saw it), so nothing that looks an id up notices the change. The
// HTML comments of the markup are not rendered. index.html keeps its <head> and its <script> tags.
//
// It was generated once from that markup and is maintained by hand from now on (the generator is not kept).
// test/app-containers.test.js compares what it renders with testing/golden/r22a/index-body.html, the frozen markup.
//
// The elements the page's scripts fill or replace later (the sidebar lists, the viewers, the status bar spans) have
// no React children here: React renders them empty and the scripts own what they put inside.
import { Sidebar } from './SidebarContainer';

/** The placeholder and the pages of the main area. */
function MainPages() {
  return (
    <>
      <div id="placeholder">
        {'\n      '}
        <div id="start-page">
          <p>Select a session from the sidebar to begin.</p>
        </div>
        {'\n    '}
      </div>
      {'\n    '}
      <div id="stats-viewer" style={{ display: 'none' }}>
        {'\n      '}
        <div id="stats-viewer-header">
          {'\n        '}
          <span id="stats-viewer-title">Activity</span>
          {'\n      '}
        </div>
        {'\n      '}
        <div id="stats-viewer-body" />
        {'\n    '}
      </div>
      {'\n    '}
      <div id="memory-viewer" style={{ display: 'none' }} />
      {'\n    '}
      <div id="agent-viewer" style={{ display: 'none' }}>
        {'\n      '}
        <div id="agent-viewer-body" />
        {'\n    '}
      </div>
      {'\n    '}
      <div id="plan-viewer" style={{ display: 'none' }} />
      {'\n    '}
      <div id="project-viewer" style={{ display: 'none' }} />
      {'\n    '}
      <div id="settings-viewer" style={{ display: 'none' }}>
        {'\n      '}
        <div id="settings-viewer-header">
          {'\n        '}
          <span id="settings-viewer-title">Settings</span>
          {'\n      '}
        </div>
        {'\n      '}
        <div id="settings-viewer-body" />
        {'\n    '}
      </div>
    </>
  );
}

/** The Task Manager page. */
function ProcessViewer() {
  return (
    <div id="process-viewer" style={{ display: 'none' }}>
      {'\n      '}
      <div id="process-viewer-header">
        {'\n        '}
        <span id="process-viewer-title">Task Manager</span>
        {'\n        '}
        <span id="process-viewer-status" className="pm-status" />
        {'\n        '}
        <button id="process-viewer-refresh" type="button" title="Refresh now" aria-label="Refresh now">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a9 9 0 1 1-2.64-6.36" />
            <path d="M21 3v6h-6" />
          </svg>
        </button>
        {'\n        '}
        <button id="process-viewer-close" type="button" title="Close" aria-label="Close">
          {'×'}
        </button>
        {'\n      '}
      </div>
      {'\n      '}
      <div id="process-viewer-body" />
      {'\n    '}
    </div>
  );
}

/** The panel of a session that does not run: load earlier messages, resume, fork. */
function StoppedSession() {
  return (
    <div id="stopped-session" hidden>
      {'\n        '}
      <div id="load-earlier" hidden>
        {'\n          '}
        <span id="load-earlier-bubble" aria-hidden="true" hidden />
        {'\n          '}
        <button id="load-earlier-btn" type="button" title="Click to load them. Hold and slide up to load more at once (or use the up and down arrow keys).">
          {'\n            '}
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5" />
            <path d="M5 12l7-7 7 7" />
          </svg>
          {'\n            '}
          <span id="load-earlier-label" aria-live="polite" />
          {'\n          '}
        </button>
        {'\n        '}
      </div>
      {'\n        '}
      <span id="stopped-state" />
      {'\n        '}
      <span id="stopped-error" role="alert" />
      {'\n        '}
      <button id="stopped-resume" className="ws-btn ws-btn--primary" type="button">
        Resume
      </button>
      {'\n        '}
      <button id="stopped-options" className="ws-btn" type="button">
        Resume with options…
      </button>
      {'\n        '}
      <button id="stopped-fork" className="ws-btn" type="button">
        Fork
      </button>
      {'\n      '}
    </div>
  );
}

/** A session's messages. */
function JsonlViewer() {
  return (
    <div id="jsonl-viewer" style={{ display: 'none' }}>
      {'\n      '}
      <div id="jsonl-viewer-header">
        {'\n        '}
        <span id="jsonl-viewer-title">Message History</span>
        {'\n        '}
        <span id="jsonl-viewer-session-id" />
        {'\n      '}
      </div>
      {'\n      '}
      <div id="jsonl-viewer-body" />
      {'\n      '}
      <StoppedSession />
      {'\n    '}
    </div>
  );
}

/** What runs in the terminal on show, and its buttons. */
function TerminalHeader() {
  return (
    <div id="terminal-header" style={{ display: 'none' }}>
      {'\n        '}
      <div id="terminal-header-info">
        {'\n          '}
        <span id="terminal-header-name" />
        {'\n          '}
        <span id="terminal-header-pty-title" style={{ display: 'none' }} />
        {'\n          '}
        <span id="terminal-header-id" />
        {'\n          '}
        <span id="terminal-header-shell" style={{ display: 'none' }} />
        {'\n        '}
      </div>
      {'\n        '}
      <div id="terminal-header-controls">
        {'\n          '}
        <span id="terminal-header-ask" />
        {'\n          '}
        <span id="terminal-header-status" />
        {'\n          '}
        <button id="terminal-restart-task-btn" title="Restart task" style={{ display: 'none' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M20 11a8.1 8.1 0 1 0 2 5.3" />
            <path d="M20 4v7h-7" />
          </svg>
        </button>
        {'\n          '}
        <button id="terminal-stop-btn" title="Stop process">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
            <rect x="2" y="2" width="8" height="8" rx="1" />
          </svg>
        </button>
        {'\n        '}
      </div>
      {'\n      '}
    </div>
  );
}

/** The terminals, the grid and the chat. */
function TerminalArea() {
  return (
    <div id="terminal-area">
      {'\n      '}
      <TerminalHeader />
      {'\n      '}
      <div id="grid-viewer" style={{ display: 'none' }}>
        {'\n        '}
        <div id="grid-viewer-header">
          {'\n          '}
          <span id="grid-viewer-title">Session Overview</span>
          {'\n          '}
          <span id="grid-viewer-count" />
          {'\n        '}
        </div>
        {'\n      '}
      </div>
      {'\n      '}
      <div id="terminals" />
      {'\n      '}
      <div id="chat-view" />
      {'\n    '}
    </div>
  );
}

/** The main area, right of the sidebar. */
function Main() {
  return (
    <div id="main">
      {'\n    '}
      <MainPages />
      {'\n    '}
      <ProcessViewer />
      {'\n    '}
      <JsonlViewer />
      {'\n    '}
      <TerminalArea />
      {'\n  '}
    </div>
  );
}

/** The notice of an update ready to install. */
function UpdateToast() {
  return (
    <div id="update-toast" className="hidden">
      {'\n    '}
      <span id="update-toast-msg">Update ready — restart to apply</span>
      {'\n    '}
      <button id="update-restart-btn">Restart</button>
      {'\n    '}
      <button id="update-dismiss-btn">Later</button>
      {'\n  '}
    </div>
  );
}

/** The status bar before StatusBar.tsx draws in it. */
function StatusBarSlots() {
  return (
    <div id="status-bar">
      <span id="status-bar-info" />
      <span id="status-bar-resources" role="button" tabIndex={0} title="Open the Task Manager" />
      <span id="status-bar-quota" style={{ display: 'none' }}>
        <span className="quota-track">
          <span className="quota-fill" />
        </span>
        <span className="quota-pct" />
      </span>
      <span id="status-bar-activity" />
      <span id="status-bar-updater" />
    </div>
  );
}

export function AppContainers() {
  return (
    <>
      {'\n  '}
      <div id="app-container">
        {'\n  '}
        <Sidebar />
        {'\n  '}
        <div id="sidebar-resize-handle" />
        {'\n  '}
        <Main />
        {'\n  '}
        <div id="session-map" />
        {'\n  '}
      </div>
      {'\n  '}
      <UpdateToast />
      {'\n  '}
      <StatusBarSlots />
      {'\n  '}
    </>
  );
}
