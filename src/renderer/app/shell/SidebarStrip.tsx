// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The strip on top of the sidebar, as the page's markup has it (Containers.tsx),
// in two rows. The upper one, smaller, opens a page or a window: the Task
// Manager, Stats, the notification center, the settings, the mobile devices and,
// last, the sidebar's own window (views/sidebar/undock.tsx adds it). The lower
// one changes the list under it, and hides the sidebar. The shell draws the icons
// of the buttons that are empty here and hears the clicks (sidebar-controls.ts,
// views/notifications/install.tsx).
import type { ReactElement } from 'react';

/** The tabs that change the list under them. */
function ListTabs(): ReactElement {
  return (
    <>
      <button className="sidebar-tab" data-tab="projects" data-tip="Projects" aria-label="Projects">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect width="20" height="14" x="2" y="7" rx="2" />
          <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
        </svg>
      </button>
      {'\n          '}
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
      {'\n          '}
      <button className="sidebar-tab" data-tab="agents" data-tip="Agents" aria-label="Agents">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 8V4H8" />
          <rect width="16" height="12" x="4" y="8" rx="2" />
          <path d="M2 14h2" />
          <path d="M20 14h2" />
          <path d="M15 13v2" />
          <path d="M9 13v2" />
        </svg>
      </button>
      {'\n          '}
      <button className="sidebar-tab" data-tab="plans" data-tip="Plans" aria-label="Plans">
        <svg width="18" height="18" viewBox="0 0 17 17" fill="currentColor" stroke="currentColor" strokeWidth="0">
          <path d="M14 2v-2h-13v17h13v-2h2v-13h-2zM2 16v-15h2v15h-2zM13 16h-8v-15h8v15zM15 14h-1v-3h1v3zM15 10h-1v-3h1v3zM14 6v-3h1v3h-1zM6 4h5v1h-5v-1zM6 6h4v1h-4v-1z" />
        </svg>
      </button>
      {'\n          '}
      <button className="sidebar-tab" data-tab="memory" data-tip="Files" aria-label="Files">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 7h-3a2 2 0 0 1-2-2V2" />
          <path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z" />
          <path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h9.8" />
        </svg>
      </button>
      {'\n          '}
    </>
  );
}

/** What opens a page in the main area or a window: smaller, lit by its colour alone while it is on screen. */
function PagesRow(): ReactElement {
  return (
    <div className="sidebar-pages">
      {'\n          '}
      {'\n          '}
      <button className="sidebar-tab" id="task-manager-tab" data-tip="Task Manager" data-window="task-manager" aria-label="Task Manager" />
      {'\n          '}
      <button className="sidebar-tab" data-tab="stats" data-tip="Stats" data-window="stats" aria-label="Stats">
        <svg width="15" height="15" viewBox="0 0 512 512" fill="currentColor" stroke="currentColor" strokeWidth="0">
          <path d="M128 496H48V304h80zm224 0h-80V208h80zm112 0h-80V96h80zm-224 0h-80V16h80z" />
        </svg>
      </button>
      {'\n          '}
      <button className="sidebar-tab" id="notifications-btn" data-tip="Notifications" data-window="notifications" aria-label="Notifications" />
      {'\n          '}
      <button className="sidebar-tab" id="global-settings-btn" data-tip="Global settings" aria-label="Global settings" />
      {'\n          '}
      <button id="remote-access-devices-btn" type="button" aria-label="Mobile devices" title="Mobile devices">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="6" y="2" width="12" height="20" rx="2.5" />
          <path d="M11 18h2" />
        </svg>
        <span className="remote-access-count" />
      </button>
      {'\n        '}
    </div>
  );
}

export function SidebarStrip(): ReactElement {
  return (
    <div id="sidebar-tabs">
      {'\n        '}
      <PagesRow />
      {'\n        '}
      <div className="sidebar-lists">
        {'\n          '}
        <ListTabs />
        <button id="sidebar-collapse-btn" title="Hide sidebar">
          <svg stroke="currentColor" fill="currentColor" strokeWidth="0" viewBox="0 0 24 24" height="20" width="20" xmlns="http://www.w3.org/2000/svg">
            <path d="M18 3a3 3 0 0 1 2.995 2.824l.005 .176v12a3 3 0 0 1 -2.824 2.995l-.176 .005h-12a3 3 0 0 1 -2.995 -2.824l-.005 -.176v-12a3 3 0 0 1 2.824 -2.995l.176 -.005h12zm0 2h-9v14h9a1 1 0 0 0 .993 -.883l.007 -.117v-12a1 1 0 0 0 -.883 -.993l-.117 -.007zm-2.293 4.293a1 1 0 0 1 .083 1.32l-.083 .094l-1.292 1.293l1.292 1.293a1 1 0 0 1 .083 1.32l-.083 .094a1 1 0 0 1 -1.32 .083l-.094 -.083l-2 -2a1 1 0 0 1 -.083 -1.32l.083 -.094l2 -2a1 1 0 0 1 1.414 0z" />
          </svg>
        </button>
        {'\n        '}
      </div>
      {'\n      '}
    </div>
  );
}
