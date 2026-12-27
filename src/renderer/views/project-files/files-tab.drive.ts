// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The driver of the project Files tab's goldens (files-tab.golden.test.tsx):
// opens index.html with the classic scripts the tab needs (the legacy
// project-files-view.js, or none when the TypeScript module is installed over
// the page), the stand-ins of what projects-view.js, the app shell and the viewers
// give it, a made-up project with a fake file system behind window.api, then
// runs one scenario of interactions and takes a snapshot after each step:
// the tab's normalized HTML, the menu or dialog on top, the window.api calls,
// the page stand-ins' calls, alerts and the stored keys.
//   files-tab.drive-model.ts     the project and its files    files-tab.drive-page.ts  the page's stand-ins
//   files-tab.drive-recorder.ts  snapshots and actions        files-tab.drive-fakes.ts viewer and editor tabs
//   files-tab.drive-browse.ts, -actions.ts, -windows.ts       the scenarios
/// <reference types="node" />
import * as React from 'react';
import { createRequire } from 'node:module';
import { fakeClasses } from './files-tab.drive-fakes';
import { ACTION_SCENARIOS } from './files-tab.drive-actions';
import { BROWSE_SCENARIOS } from './files-tab.drive-browse';
import { NOW, SESSIONS, apiResults, makeFs, makeProject } from './files-tab.drive-model';
import type { FsModel, Project } from './files-tab.drive-model';
import { BARE_NAMES, pageGlobals } from './files-tab.drive-page';
import type { PageOpts } from './files-tab.drive-page';
import type { Golden, Scenario, View } from './files-tab.drive-recorder';
import { WINDOW_SCENARIOS } from './files-tab.drive-windows';

const require = createRequire(import.meta.url);
// project-window.js is TypeScript now (R20b, views/project-page/project-window.ts): once the file is gone, its part of the
// islands bundle gives the page PROJECT_WINDOW (from the page's address) before the other scripts.
const { r20bInstallProjectWindow, r20bScripts } = require('../../../../testing/r20b-islands-classic.js') as {
  r20bInstallProjectWindow: (win: { eval(code: string): unknown }) => void;
  r20bScripts: (names: string[]) => string[];
};

export { fakeClasses, pageGlobals };
export { APP, FEATURE, NOW, ROOT, SESSIONS, apiResults, makeFs, makeProject } from './files-tab.drive-model';
export { Recorder, makeDriver } from './files-tab.drive-recorder';
export type { Golden, Project, View };

/** The classic scripts of index.html the tab runs with. */
const SCRIPTS = r20bScripts(['project-window.js', 'file-selection.js']);

/**
 * index.html with the page stand-ins and the TypeScript tab installed over it;
 * `projectViewer` holds an empty #ws-body.
 */
export async function openPage(golden: Golden, opts: PageOpts & { install?: () => Promise<void> }): Promise<{ view: View; log: unknown[]; project: Project; fsModel: FsModel }> {
  const log: unknown[] = [];
  const project = opts.project ?? makeProject(true, opts.sessions ? SESSIONS : []);
  const fsModel = opts.fsModel ?? makeFs();
  const platform = opts.platform ?? 'linux';
  const view = await golden.loadLegacy({
    page: 'index',
    url: `http://localhost/index.html${opts.windowQuery ?? ''}`,
    results: apiResults(fsModel, opts.results),
    time: NOW,
    scripts: SCRIPTS,
    globals: {
      ...pageGlobals({ ...opts, project }, log),
      CSS: { escape: (s: string) => s.replace(/["\\]/g, '\\$&') },
    },
    onScriptError: 'collect',
    beforeScripts: (env: View) => {
      r20bInstallProjectWindow(env.window);
    },
  });
  const api: object = view.window.api;
  const get = (t: object, p: string | symbol): unknown => {
    if (p === 'platform') return platform;
    return Reflect.get(t, p);
  };
  Object.defineProperty(view.window, 'api', { configurable: true, writable: true, value: new Proxy(api, { get }) });
  // jsdom lacks scrollIntoView and layout.
  view.window.Element.prototype.scrollIntoView = function scrollIntoView(this: Element, o: unknown) {
    log.push(['scrollIntoView', this.getAttribute('data-rel'), o]);
  };
  const viewer = view.document.getElementById('project-viewer') || view.document.body.appendChild(Object.assign(view.document.createElement('div'), { id: 'project-viewer' }));
  viewer.innerHTML = '<div id="ws-body"></div>';
  Object.defineProperty(view.window, 'projectViewer', { configurable: true, writable: true, value: viewer });
  // The TypeScript module over the page: renderReact installs the page's globals (window, document, the fake clock) for it,
  // the page's lexical names are read at call time as bare names, and the island publishes the old names.
  const page: View = await golden.renderReact(React.createElement(React.Fragment), { env: view, lexical: BARE_NAMES });
  await opts.install?.();
  // R23e: the tab imports what it called by bare name; the world's stand-ins are what it calls.
  (await import('./files-tab-world')).pointFilesEnvAt((name): unknown => Reflect.get(globalThis, name));
  page.fake.take();
  return { view: page, log, project, fsModel };
}

export const SCENARIOS: Record<string, Scenario> = { ...BROWSE_SCENARIOS, ...ACTION_SCENARIOS, ...WINDOW_SCENARIOS };
