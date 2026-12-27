// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The markup of the sidebar window's page (window-page.js).

const ICON = '<svg width="18" height="18" viewBox="0 0 24 24"><path d="M0 0"/></svg>';
const PAGE = `<!doctype html><html lang="en" data-app-theme="dark" data-platform="mac"><head><meta charset="UTF-8"><title>Axiboard</title>
<link rel="stylesheet" href="app-theme.css">
<style data-app-theme-vars>:root { --bg: #111; }</style>
<style>#sidebar { width: 260px; }</style>
</head><body class="platform-mac theme-dark">
<div id="app-container">
<div id="sidebar">
  <button id="sidebar-expand-btn" title="Show sidebar">${ICON}</button>
  <div id="sidebar-header">
    <div id="sidebar-tabs">
      <div class="sidebar-pages">
        <!-- These open a page or a window instead of changing the sidebar. -->
        <button class="sidebar-tab" id="task-manager-tab" data-tip="Task Manager" data-window="task-manager" aria-label="Task Manager"></button>
        <button class="sidebar-tab" data-tab="stats" data-tip="Stats" data-window="stats" aria-label="Stats">${ICON}</button>
        <button class="sidebar-tab" id="global-settings-btn" data-tip="Global settings" aria-label="Global settings"></button>
        <button id="remote-access-devices-btn" type="button" aria-label="Mobile devices" title="Mobile devices">${ICON}<span class="remote-access-count"></span></button>
      </div>
      <div class="sidebar-lists">
        <button class="sidebar-tab" data-tab="projects" data-tip="Projects" aria-label="Projects">${ICON}</button>
        <button class="sidebar-tab active" data-tab="sessions" data-tip="Sessions" aria-label="Sessions">${ICON}</button>
        <button class="sidebar-tab" data-tab="plans" data-tip="Plans" aria-label="Plans">${ICON}</button>
        <button class="sidebar-tab" data-tab="memory" data-tip="Files" aria-label="Files">${ICON}</button>
        <button id="sidebar-collapse-btn" title="Hide sidebar">${ICON}</button>
      </div>
    </div>
  </div>
  <div id="search-bar"><input id="search-input" type="text" placeholder="Search sessions..."></div>
  <div id="sidebar-content"><div class="session-row" data-id="s1">First session</div><div class="session-row" data-id="s2">Second session</div></div>
  <div id="projects-content" style="display:none;"><div class="project-row">Alpha</div></div>
  <div id="sidebar-drop-overlay" hidden>
    <div class="sidebar-drop-half" data-drop="here">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>
      <span class="sidebar-drop-title">Open here</span>
      <span class="sidebar-drop-hint">In the Files tab's editor</span>
    </div>
    <div class="sidebar-drop-half" data-drop="window">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>
      <span class="sidebar-drop-title">Open in new window</span>
      <span class="sidebar-drop-hint">An editor of its own</span>
    </div>
  </div>
</div>
<div id="sidebar-resize-handle"></div>
<div id="main"><div id="placeholder"><p>Select a session from the sidebar to begin.</p></div></div>
</div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

module.exports = { PAGE };
