// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of app/shell/install.ts (app.js's state and every top-level function it declared), for the tests that
// drive a page by them (testing/page-names/README.md): the state (./state.ts), the chains of launchNewSession and
// openSession (./open-session.ts), and each module's functions under their names, published with the sidebar's reveal
// (views/sidebar/reveal.ts) as openSession and launchNewSession are.
import { withReveal } from '../../../../src/renderer/views/sidebar/reveal';
import * as core from '../../../../src/renderer/app/shell/core';
import * as activity from '../../../../src/renderer/app/shell/activity';
import * as ipc from '../../../../src/renderer/app/shell/ipc';
import * as sidebarControls from '../../../../src/renderer/app/shell/sidebar-controls';
import * as running from '../../../../src/renderer/app/shell/running';
import * as projects from '../../../../src/renderer/app/shell/projects';
import * as openSession from '../../../../src/renderer/app/shell/open-session';
import * as tabs from '../../../../src/renderer/app/shell/tabs';
import * as init from '../../../../src/renderer/app/shell/init';
import * as statusBar from '../../../../src/renderer/app/shell/status-bar';
import { publishSessionOpeners } from './open-session';
import { publishAppState } from './state';
import { publishWindowMode } from './window-mode';
import { pageWindow } from '../../publish';

type AnyFunction = (...args: never[]) => unknown;

/** Each module's top-level functions, in app.js's order (published under their names). */
const GLOBALS: Record<string, AnyFunction>[] = [
  core.globals, activity.globals, ipc.globals, sidebarControls.globals, running.globals,
  projects.globals, openSession.globals, tabs.globals, init.globals, statusBar.globals,
];

export function installAppShell(target: Record<string, unknown> = pageWindow()): void {
  publishWindowMode(target);
  publishAppState({ planPanel: () => core.planPanel() }, target);
  // launchNewSession and openSession: open-session.ts's chains (a session or project window replaces them).
  publishSessionOpeners(target);
  for (const globals of GLOBALS) {
    for (const [name, fn] of Object.entries(globals)) target[name] = withReveal(name, fn as AnyFunction);
  }
}
