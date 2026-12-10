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
import { SearchActions } from './SearchActions';

export function AppContainers() {
  return (
    <>
      {'\n  '}
      <div id="app-container">
        {'\n  '}
        <div id="sidebar">
          {'\n    '}
          <button id="sidebar-expand-btn" title="Show sidebar">
            <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 24 24" height="20" width="20" xmlns="http://www.w3.org/2000/svg">
              <path d="M18 3a3 3 0 0 1 2.995 2.824l.005 .176v12a3 3 0 0 1 -2.824 2.995l-.176 .005h-12a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-12a3 3 0 0 1 2.824 -2.995l.176 -.005h12zm-3 2h-9a1 1 0 0 0 -.993 .883l-.007 .117v12a1 1 0 0 0 .883 .993l.117 .007h9v-14zm-5.387 4.21l.094 .083l2 2a1 1 0 0 1 .083 1.32l-.083 .094l-2 2a1 1 0 0 1 -1.497 -1.32l.083 -.094l1.292 -1.293l-1.292 -1.293a1 1 0 0 1 -.083 -1.32l.083 -.094a1 1 0 0 1 1.32 -.083z" />
            </svg>
          </button>
          {'\n    '}
          <div id="sidebar-header">
            {'\n      '}
            <div id="sidebar-tabs">
              {'\n        '}
              <button className="sidebar-tab" data-tab="projects" data-tip="Projects" aria-label="Projects">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="20" height="14" x="2" y="7" rx="2" />
                  <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                </svg>
              </button>
              {'\n        '}
              <button className="sidebar-tab active" data-tab="sessions" data-tip="Sessions" aria-label="Sessions">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                  <path d="M16 3h3a2 2 0 0 1 2 2v3" />
                  <path d="M8 21H5a2 2 0 0 1-2-2v-3" />
                  <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                  <path d="m8 10 2 2-2 2" />
                  <path d="M13 14h3" />
                </svg>
              </button>
              {'\n        '}
              <button className="sidebar-tab" data-tab="plans" data-tip="Plans" aria-label="Plans">
                <svg width="18" height="18" viewBox="0 0 17 17" fill="currentColor" stroke="currentColor" strokeWidth="0">
                  <path d="M14 2v-2h-13v17h13v-2h2v-13h-2zM2 16v-15h2v15h-2zM13 16h-8v-15h8v15zM15 14h-1v-3h1v3zM15 10h-1v-3h1v3zM14 6v-3h1v3h-1zM6 4h5v1h-5v-1zM6 6h4v1h-4v-1z" />
                </svg>
              </button>
              {'\n        '}
              <button className="sidebar-tab" data-tab="memory" data-tip="Files" aria-label="Files">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 7h-3a2 2 0 0 1-2-2V2" />
                  <path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" />
                  <path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" />
                </svg>
              </button>
              {'\n        '}
              <button className="sidebar-tab" data-tab="stats" data-tip="Stats" data-window="stats" aria-label="Stats">
                <svg width="18" height="18" viewBox="0 0 512 512" fill="currentColor" stroke="currentColor" strokeWidth="0">
                  <path d="M128 496H48V304h80zm224 0h-80V208h80zm112 0h-80V96h80zm-224 0h-80V16h80z" />
                </svg>
              </button>
              {'\n        '}
              {'\n        '}
              <button className="sidebar-tab" id="task-manager-tab" data-tip="Task Manager" data-window="task-manager" aria-label="Task Manager" />
              {'\n        '}
              <button className="sidebar-tab" id="global-settings-btn" data-tip="Global settings" aria-label="Global settings" />
              {'\n        '}
              <button id="remote-access-devices-btn" type="button" aria-label="Mobile devices" title="Mobile devices">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="6" y="2" width="12" height="20" rx="2.5" />
                  <path d="M11 18h2" />
                </svg>
                <span className="remote-access-count" />
              </button>
              {'\n        '}
              <button id="sidebar-collapse-btn" title="Hide sidebar">
                <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 24 24" height="20" width="20" xmlns="http://www.w3.org/2000/svg">
                  <path d="M18 3a3 3 0 0 1 2.995 2.824l.005 .176v12a3 3 0 0 1 -2.824 2.995l-.176 .005h-12a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-12a3 3 0 0 1 2.824 -2.995l.176 -.005h12zm0 2h-9v14h9a1 1 0 0 0 .993 -.883l.007 -.117v-12a1 1 0 0 0 -.883 -.993l-.117 -.007zm-2.293 4.293a1 1 0 0 1 .083 1.32l-.083 .094l-1.292 1.293l1.292 1.293a1 1 0 0 1 .083 1.32l-.083 .094a1 1 0 0 1 -1.32 .083l-.094 -.083l-2 -2a1 1 0 0 1 -.083 -1.32l.083 -.094l2 -2a1 1 0 0 1 1.414 0z" />
                </svg>
              </button>
              {'\n      '}
            </div>
            {'\n      '}
            <div id="session-filters">
              {'\n        '}
              <div className="session-filter-row">
                {'\n          '}
                <select id="session-status-select" className="session-filter-select" title="Show sessions by status" aria-label="Status">
                  {'\n            '}
                  <option value="all">All statuses</option>
                  {'\n            '}
                  <option value="running">Running</option>
                  {'\n            '}
                  <option value="attention">Needs input</option>
                  {'\n            '}
                  <option value="stopped">Not running</option>
                  {'\n          '}
                </select>
                {'\n          '}
                <select id="session-pinned-select" className="session-filter-select" title="Show pinned or unpinned sessions" aria-label="Pinned">
                  {'\n            '}
                  <option value="all">Pinned or not</option>
                  {'\n            '}
                  <option value="pinned">Pinned</option>
                  {'\n            '}
                  <option value="unpinned">Not pinned</option>
                  {'\n          '}
                </select>
                {'\n          '}
                <select id="session-order-select" className="session-filter-select" title="Order sessions by" aria-label="Order">
                  {'\n            '}
                  <option value="recent">Most recent first</option>
                  {'\n            '}
                  <option value="priority">
                    {'Running & pinned first'}
                  </option>
                  {'\n          '}
                </select>
                {'\n        '}
              </div>
              {'\n        '}
              <div className="session-filter-row">
                {'\n          '}
                <label id="group-folders-label" title="List sessions under their folders">
                  <input type="checkbox" id="group-folders-toggle" />
                  <span>Group by folders</span>
                </label>
                {'\n          '}
                <button id="archive-toggle" title="Show archived sessions" />
                {'\n          '}
                <span id="loading-status" style={{ display: 'none' }} />
                {'\n          '}
                <button id="resort-btn" title="Re-sort sessions">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                </button>
                {'\n        '}
              </div>
              {'\n      '}
            </div>
            {'\n    '}
          </div>
          {'\n    '}
          <div id="search-bar">
            {'\n      '}
            <input id="search-input" type="text" placeholder="Search sessions..." />
            {'\n      '}
            <button id="search-clear" type="button" aria-label="Clear search">
              {'×'}
            </button>
            {'\n      '}
            <button id="search-titles-toggle" type="button" title="Search titles only" aria-label="Search titles only">Tt</button>
            {'\n      '}
            <select id="projects-group-select" title="Group each project's sessions by" aria-label="Group sessions by">
              {'\n        '}
              <option value="time">Time</option>
              {'\n        '}
              <option value="track">Track</option>
              {'\n        '}
              <option value="state">State</option>
              {'\n        '}
              <option value="launcher">Launched by</option>
              {'\n      '}
            </select>
            {'\n    '}
          </div>
          {'\n    '}
          {'\n    '}
          <div id="overview-panel" hidden />
          {'\n    '}
          {'\n    '}
          <div id="files-filters" style={{ display: 'none' }}>
            {'\n      '}
            <select id="files-filter-select" className="session-filter-select" title="Show the files of the list" aria-label="Show">
              {'\n        '}
              <option value="all">All files</option>
              {'\n        '}
              <option value="agents">Agent files</option>
              {'\n        '}
              <option value="opened">Opened files</option>
              {'\n      '}
            </select>
            {'\n    '}
          </div>
          {'\n    '}
          {'\n    '}
          <div id="plans-filters" style={{ display: 'none' }}>
            {'\n      '}
            <select id="plans-group-select" className="session-filter-select" title="Group the plans by" aria-label="Group plans by" />
            {'\n      '}
            <button id="plans-filter-btn" className="session-filter-select" type="button" title="Filter the plans" aria-label="Filter plans" aria-haspopup="menu">All plans</button>
            {'\n      '}
            <select id="plans-sort-select" className="session-filter-select" title="Sort the plans by" aria-label="Sort plans by" />
            {'\n    '}
          </div>
          {'\n    '}
          <SearchActions />
          {'\n    '}
          <div id="sidebar-content" />
          {'\n    '}
          <div id="projects-content" style={{ display: 'none' }} />
          {'\n    '}
          {'\n    '}
          <div id="donate-bar" hidden />
          {'\n    '}
          <div id="plans-content" style={{ display: 'none' }} />
          {'\n    '}
          <div id="stats-content" style={{ display: 'none' }}>
            {'\n      '}
            <div className="plans-empty">Click the Stats tab to view activity heatmap.</div>
            {'\n    '}
          </div>
          {'\n    '}
          <div id="memory-content" style={{ display: 'none' }} />
          {'\n    '}
          {'\n    '}
        </div>
        {'\n  '}
        <div id="sidebar-resize-handle" />
        {'\n  '}
        <div id="main">
          {'\n    '}
          <div id="placeholder">
            {'\n      '}
            <p>Select a session from the sidebar to begin.</p>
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
          {'\n    '}
          <div id="process-viewer" style={{ display: 'none' }}>
            {'\n      '}
            <div id="process-viewer-header">
              {'\n        '}
              <span id="process-viewer-title">Task Manager</span>
              {'\n        '}
              <span id="process-viewer-subtitle">RAM per session</span>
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
          {'\n    '}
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
              <button id="stopped-resume" className="ws-btn ws-btn--primary" type="button">Resume</button>
              {'\n        '}
              <button id="stopped-options" className="ws-btn" type="button">Resume with options…</button>
              {'\n        '}
              <button id="stopped-fork" className="ws-btn" type="button">Fork</button>
              {'\n      '}
            </div>
            {'\n    '}
          </div>
          {'\n    '}
          <div id="terminal-area">
            {'\n      '}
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
          {'\n  '}
        </div>
        {'\n  '}
      </div>
      {'\n  '}
      <div id="update-toast" className="hidden">
        {'\n    '}
        <span id="update-toast-msg">Update ready — restart to apply</span>
        {'\n    '}
        <button id="update-restart-btn">Restart</button>
        {'\n    '}
        <button id="update-dismiss-btn">Later</button>
        {'\n  '}
      </div>
      {'\n  '}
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
      {'\n  '}
    </>
  );
}
