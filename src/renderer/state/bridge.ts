// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.__ax: the store bridge (what the islands bundle shared with the legacy scripts; modules now import app/shell/state.ts).
// - state.sessionMap: the shell's sessionMap, as an ObservableMap (app/shell/state.ts
//   sessionMap() takes it from here, as the old app.js did);
// - state.values: the shell's reassigned values (the old app.js `let`s) as
//   ObservableValues (app/shell/state.ts goes through their setters);
// - state.signals: named change signals, fired after a change of a value;
// - dev: what the run-desktop skill and the boot check reach in a running app
//   (app/dev-bridge.ts), index.html only.
import { ObservableMap, ObservableValue, Signals } from './observable';

export interface SbState {
  sessionMap: ObservableMap<string, Record<string, unknown>>;
  values: Map<string, ObservableValue<unknown>>;
  signals: Signals;
}

/** index.html's dev and E2E hooks (app/dev-bridge.ts): the shell's state, read-only, and the actions the drivers run. */
export interface SbDev {
  /** The app shell's state (activeTab, activeSessionId, ...), read-only. */
  readonly app: Readonly<Record<string, unknown>>;
  /** Reads the projects again and draws the sidebar (app/shell/projects.ts). */
  loadProjects(options?: { resort?: boolean; reason?: string }): Promise<void>;
  /** What a drop of files on the sidebar does, with paths on disk ('here' or 'window'). */
  openDroppedFiles(paths: string[], target: string): Promise<void>;
}

export interface SbBridge {
  version: 1;
  state: SbState;
  dev?: SbDev;
}

export function createBridge(): SbBridge {
  return {
    version: 1,
    state: { sessionMap: new ObservableMap(), values: new Map(), signals: new Signals() },
  };
}

/** Install window.__ax once (a second call keeps the first); returns it. */
export function installBridge(target: Window = window): SbBridge {
  if (!target.__ax) target.__ax = createBridge();
  return target.__ax;
}

/** The bridge, or undefined when the islands bundle is not on this page. */
export function bridge(): SbBridge | undefined {
  return window.__ax;
}

/**
 * The ObservableValue named `name`, made with `initial` the first time. One map keeps the values of every type, which
 * the compiler cannot express: the overload says which one a name holds.
 */
export function stateValue<T>(name: string, initial: T): ObservableValue<T>;
export function stateValue(name: string, initial: unknown): ObservableValue<unknown> {
  const ax = installBridge();
  let value = ax.state.values.get(name);
  if (!value) {
    value = new ObservableValue<unknown>(initial);
    ax.state.values.set(name, value);
  }
  return value;
}
