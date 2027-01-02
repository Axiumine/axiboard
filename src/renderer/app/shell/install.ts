// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main page's app shell (R22a; was the classic script legacy/app.js, the
// last but one <script> of the old index.html). Installed by the islands bundle,
// the page's one module script:
//
// - at install: nothing (since R23g the shell publishes nothing on window: its modules import what
//   they use, state.ts too, and the page's other modules import them; the names app.js declared, as page globals, are the tests':
//   testing/page-names/app/shell/install.ts). openSession, launchNewSession and showSession are chains their modules
//   keep (replaceable.ts): the DOMContentLoaded wrappers of the session window, the overview and the project window
//   wrap them with wrapOpenSession and the like;
// - at boot, on the first DOMContentLoaded listener of the page (a capturing
//   listener on window, registered here, before every other install registers
//   its own): what the old app.js ran at its top level, in its order. Every module
//   has been imported by then, as every classic script had run when app.js
//   ran after them.
//
// The ten modules hold app.js's sections in their order: core (elements,
// planPanel, the active session), activity (unread, attention, notices), ipc
// (the session events of the main process), sidebar-controls (the list's
// controls and the search box), running (stop, poll, running marks, the
// terminal header), projects (loadProjects and the persisted terminals),
// open-session (launch, open, unarchive), tabs (tab switching, the sidebar's
// toggle and width, shortcuts), init (the restore flow at boot) and
// status-bar (status text, resources, updater, quota gauges).
import { createElement } from 'react';
import { createPortal } from 'react-dom';
import { mountIsland } from '../mount';
import { step } from '../step';
import { AppContainers } from './Containers';
import { app } from './state';
import { keysOf } from '../../../common/unknown-values';
import * as core from './core';
import * as activity from './activity';
import * as ipc from './ipc';
import * as sidebarControls from './sidebar-controls';
import * as running from './running';
import * as projects from './projects';
import * as openSession from './open-session';
import * as tabs from './tabs';
import * as init from './init';
import * as statusBar from './status-bar';
import { followHandoffs } from '../../state/handoffs';
import { followSessionsLater } from '../../state/session-later';
import { followSessionPullRequests } from '../../state/session-pull-requests';
import { followMenuClis } from '../../ui/utils';
import { followOtherClis } from '../../state/other-clis';
import { offerContinuationWith } from './limit-offer';
import { showContinueDialog } from '../../views/dialogs/dialogs';

let booted = false;

/**
 * What app.js ran at its top level, once. Each part starts on its own: one that throws is reported
 * (app/step.ts) and the parts after it start all the same, so a failure leaves a window with a
 * missing part instead of an empty one.
 */
export function bootAppShell(): void {
  if (booted) return;
  booted = true;
  // app.js's lets got their first values as the script ran: read each once, in its order.
  step('state', () => {
    for (const name of keysOf(app)) Reflect.get(app, name);
  });
  step('core', core.startCore);
  step('activity', activity.startActivity);
  step('ipc', ipc.startIpc);
  step('sidebar-controls', sidebarControls.startSidebarControls);
  step('running', running.startRunning);
  step('projects', projects.startProjects);
  step('open-session', openSession.startOpenSession);
  step('tabs', tabs.startTabs);
  // The status bar is drawn next: its offer needs the window it opens.
  offerContinuationWith(showContinueDialog);
  step('init', init.startInit);
  step('status-bar', statusBar.startStatusBar);
  step('menu-clis', followMenuClis);
  step('other-clis', followOtherClis);
  // Read before the projects are, the links are there when the list is first drawn.
  const redraw = (): void => {
    if (app.cachedAllProjects.length) sidebarControls.refreshSidebar();
  };
  step('handoffs', () => followHandoffs(redraw));
  step('session-pull-requests', () => followSessionPullRequests(redraw));
  step('sessions-later', () => followSessionsLater(redraw));
}

export function installAppShell(): void {
  // A capturing listener on window runs before every listener on document, and before the other capturing ones
  // registered later (views/sidebar/install.ts runs the sidebar's parts that way, where their scripts came after the old app.js).
  window.addEventListener('DOMContentLoaded', bootAppShell, { capture: true, once: true });
}

/**
 * The page's containers (index.html's markup until R22a; Containers.tsx), rendered now, at the end of <body>, before
 * any other install looks an element up. A page that still has the markup (a test that put it in)
 * keeps it. They never re-render: what the modules put inside them stays theirs.
 */
export function installAppContainers(): void {
  if (document.getElementById('app-container')) return;
  mountIsland(document.createElement('div'), createPortal(createElement(AppContainers), document.body), { sync: true });
}
