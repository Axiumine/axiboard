// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A world for the coverage tests of the project Files tab (src/renderer/views/project-files/files-tab.tsx): a fresh copy of the
// module for each test, its calls into the page (filesEnv) pointed at plain stand-ins that record, and a window.api made of
// whatever methods the test gives. The goldens' own world (files-tab.drive.ts) is the base; a test replaces what it needs.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { fakeClasses, makeProject, pageGlobals } from '../src/renderer/views/project-files/files-tab.drive';
import type { Project } from '../src/renderer/views/project-files/files-tab.drive';
import { callable, keysOf, must } from './must';
import { partly } from './stand-in';

export { APP, FEATURE, ROOT, makeProject } from '../src/renderer/views/project-files/files-tab.drive';

// loadTab imports the tab afresh for each test, in its beforeEach. The first import also compiles the tab's modules, about
// two seconds alone and more than the ten seconds a hook has on a loaded computer: they are compiled here, once, when the
// test file loads. Each import after it only runs them again, which takes a few tens of milliseconds.
await import('../src/renderer/views/project-files/files-tab');
await import('../src/renderer/views/project-files/files-tab-world');

/** What a viewer panel of the tab is made with (the callbacks it has are the ones the tab gave it). */
export interface PanelOptions {
  onSave?(filePath: string, content: string, options?: unknown): Promise<{ ok: boolean }>;
  onClose?(): void;
  openFile?(filePath: string, at?: { line?: number; column?: number }): Promise<unknown>;
  openLinked?(filePath: string, at?: { line?: number; column?: number }): Promise<unknown>;
  [name: string]: unknown;
}

/** The viewers made so far, in order. */
export const madePanels: RecPanel[] = [];

/** A viewer panel that keeps what it was made with and what was asked of it. */
export class RecPanel {
  filePath: string | null = null;
  host: HTMLElement;
  options: PanelOptions;
  calls: unknown[][] = [];
  leave = true;
  constructor(host: HTMLElement, options: PanelOptions) {
    this.host = host;
    this.options = options;
    madePanels.push(this);
  }
  open(title: string, filePath: string, content: unknown, options?: unknown): void {
    this.filePath = filePath;
    this.calls.push(['open', title, filePath, content, options]);
  }
  confirmLeave(): Promise<boolean> {
    return Promise.resolve(this.leave);
  }
  destroy(options?: unknown): void {
    this.filePath = null;
    this.calls.push(['destroy', options]);
  }
  goToLocation(line: number, column?: number): void {
    this.calls.push(['goTo', line, column]);
  }
}

type FakeTabs = InstanceType<ReturnType<typeof fakeClasses>['FakeEditorTabs']>;
const madeTabs: FakeTabs[] = [];

/** The stand-in behind an editor's tabs, for what the tabs of the app do not show (what they were made with). */
export function tabsOf(editor: { tabs: unknown }): FakeTabs {
  return must(
    madeTabs.find((made) => Object.is(made, editor.tabs)),
    'the fake tabs of the editor',
  );
}

/** The recording panel a viewer of the tab is. */
export function panelOf(viewer: unknown): RecPanel {
  return must(
    madePanels.find((made) => Object.is(made, viewer)),
    'the recording panel',
  );
}

export interface TabWorld {
  /** The freshly loaded module. */
  tab: typeof import('../src/renderer/views/project-files/files-tab');
  /** The fresh module's page (files-tab-env.ts). */
  filesEnv: (typeof import('../src/renderer/views/project-files/files-tab-env'))['filesEnv'];
  project: Project;
  /** What the page stand-ins recorded, in order. */
  log: unknown[][];
  /** The names filesEnv reads: change one and the tab sees it at its next call. */
  globals: Record<string, unknown>;
  /** The page's #project-viewer, in the document. */
  viewer: HTMLElement;
}

/** window.api with these methods (the rest are missing, as in a page that has not got them). */
/** A window.api method, as a spy. */
export type ApiSpy = Mock<(...args: unknown[]) => unknown>;

export function installApi<K extends string>(methods: Record<K, unknown>, platform = 'linux'): Record<K, ApiSpy> {
  const api: Record<string, unknown> = { platform };
  const spies = partly<Record<K, ApiSpy>>({});
  for (const name of keysOf(methods)) {
    const value = methods[name];
    const spy = vi.fn(typeof value === 'function' ? callable(value) : () => value);
    spies[name] = spy;
    api[name] = spy;
  }
  Object.assign(window, { api: api });
  if (!(globalThis as { CSS?: { escape?: unknown } }).CSS?.escape) {
    Reflect.set(globalThis, 'CSS', { escape: (value: string) => value.replace(/["\\]/g, '\\$&') });
  }
  return spies;
}

/** A fresh module, the world around it and the page's viewer (`<div id="project-viewer"><div id="ws-body"></div></div>`). */
export async function loadTab(over: Record<string, unknown> = {}, project: Project = makeProject(true)): Promise<TabWorld> {
  vi.resetModules();
  madePanels.length = 0;
  const log: unknown[][] = [];
  madeTabs.length = 0;
  const { FakeEditorTabs } = fakeClasses(log);
  class KeptTabs extends FakeEditorTabs {
    constructor(...made: ConstructorParameters<typeof FakeEditorTabs>) {
      super(...made);
      madeTabs.push(this);
    }
  }
  const globals: Record<string, unknown> = { ...pageGlobals({ project }, log), EditorTabs: KeptTabs, ViewerPanel: RecPanel, ...over };
  const viewer = document.createElement('div');
  viewer.id = 'project-viewer';
  viewer.innerHTML = '<div id="ws-body"></div>';
  document.body.replaceChildren(viewer);
  globals.projectViewer = viewer;
  localStorage.clear();
  const tab = await import('../src/renderer/views/project-files/files-tab');
  const { pointFilesEnvAt } = await import('../src/renderer/views/project-files/files-tab-world');
  pointFilesEnvAt((name) => globals[name]);
  const { filesEnv } = await import('../src/renderer/views/project-files/files-tab-env');
  return { tab, filesEnv, project, log, globals, viewer };
}
