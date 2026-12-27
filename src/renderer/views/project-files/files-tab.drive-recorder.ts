// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the golden driver (files-tab.drive.ts) does to the page it opened: the recorder of
// its snapshots and the actions a scenario runs.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { invoke, must } from '../../../../testing/must';
import type { Project } from './files-tab.drive-model';
import type { PageOpts } from './files-tab.drive-page';

const require = createRequire(import.meta.url);
const { normalizeHtml } = require('../../../../testing/golden/index.js') as { normalizeHtml: (node: Node, opts?: object) => string };

type Win = Window & typeof globalThis & Record<string, unknown>;

/** The env of loadLegacy / renderReact, as far as the driver uses it. */
export interface View {
  window: Win;
  document: Document;
  dom: { getInternalVMContext(): object };
  localStorage: { dump(): Record<string, string> };
  dialogs: { type: string; message: string }[];
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void; emit(method: string, ...args: unknown[]): number };
  html(selector?: string): string;
  click(selector: string | Element): Promise<unknown>;
  input(selector: string | Element, value: string): Promise<unknown>;
  keydown(selector: string | Element, key: string, init?: Record<string, unknown>): Promise<unknown>;
  dispatch(selector: string | Element, type: string, init?: Record<string, unknown>, ctor?: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  tick(ms: number): Promise<void>;
  run(fn: (win: Win) => unknown): Promise<unknown>;
  settle(): Promise<void>;
  unmount?(): Promise<void>;
  close(): void;
}

export interface Golden {
  loadLegacy(opts: object): Promise<View>;
  renderReact(element: unknown, opts: object): Promise<View>;
}

// --- Snapshots ---

interface Snapshot {
  step: string;
  html: string;
  overlayHtml: string;
  calls: { method: string; args: unknown[] }[];
  page: unknown[];
  alerts: string[];
  storage: Record<string, string>;
}

const OVERLAYS = ['.ctx-menu', '.add-project-overlay'];

export class Recorder {
  snaps: Snapshot[] = [];
  view: View;
  log: unknown[];
  private dialogsSeen = 0;
  constructor(view: View, log: unknown[]) {
    this.view = view;
    this.log = log;
  }

  snap(step: string): Snapshot {
    const { view } = this;
    const overlays: string[] = [];
    for (const selector of OVERLAYS) view.document.querySelectorAll(selector).forEach((el) => overlays.push(normalizeHtml(el)));
    const alerts = view.dialogs.slice(this.dialogsSeen).map((d) => `${d.type}: ${d.message}`);
    this.dialogsSeen = view.dialogs.length;
    const storage: Record<string, string> = {};
    for (const [key, value] of Object.entries(view.localStorage.dump())) if (/^(project-files|editorTabs|projectWindowFiles|files\.)/.test(key)) storage[key] = value;
    const snap: Snapshot = {
      step,
      html: view.html('#project-viewer'),
      overlayHtml: overlays.join('\n'),
      calls: view.fake.take(),
      page: this.log.splice(0),
      alerts,
      storage,
    };
    this.snaps.push(snap);
    return snap;
  }
}

interface Driver {
  view: View;
  project: Project;
  rec: Recorder;
  snap(step: string): void;
  /** Draws the tab for the project (renderFilesTab) into #ws-body. */
  draw(): Promise<void>;
  click(selector: string | Element): Promise<unknown>;
  key(selector: string | Element, key: string, init?: Record<string, unknown>): Promise<unknown>;
  rightClick(selector: string | Element): Promise<unknown>;
  type(selector: string, value: string): Promise<unknown>;
  /** Click the item of the open menu with this label. */
  menuItem(label: string): Promise<unknown>;
  /** The labels of the open menu's items, as a snapshot would see them. */
  closeMenu(): Promise<unknown>;
  row(rel: string): string;
  /** Press the open prompt's primary button (or Cancel). */
  confirmDialog(): Promise<unknown>;
  cancelDialog(): Promise<unknown>;
  call(name: string, ...args: unknown[]): Promise<unknown>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  setResult(method: string, result: unknown): void;
}

export function makeDriver(view: View, log: unknown[], project: Project): Driver {
  const rec = new Recorder(view, log);
  return {
    view,
    project,
    rec,
    snap: (step) => {
      rec.snap(step);
    },
    draw: async () => {
      await view.run((win) => {
        const body = must(win.document.getElementById('ws-body'), 'the tab body');
        invoke(win, 'renderFilesTab', project, body);
      });
      for (let i = 0; i < 4; i++) await view.settle();
    },
    click: (sel) => view.click(sel),
    key: (sel, key, init) => view.keydown(sel, key, init),
    rightClick: (sel) => view.dispatch(sel, 'contextmenu', { clientX: 30, clientY: 40 }, 'MouseEvent'),
    type: (sel, value) => view.input(sel, value),
    menuItem: async (label) => {
      const items = [...view.document.querySelectorAll<HTMLElement>('.ctx-menu .ctx-item')];
      const item = items.find((el) => el.querySelector('.ctx-label')?.textContent === label);
      if (!item) throw new Error(`no menu item ${label}: ${items.map((i) => i.textContent).join(' | ')}`);
      return view.click(item);
    },
    closeMenu: () => view.keydown(view.document.body, 'Escape'),
    row: (rel) => `#ws-files-list .ws-file-row[data-rel="${rel}"]`,
    confirmDialog: () => view.click('.add-project-overlay .add-project-add-btn'),
    cancelDialog: () => view.click('.add-project-overlay .add-project-cancel-btn'),
    call: (name, ...args) => view.run((win) => invoke(win, name, ...args)),
    tick: (ms) => view.tick(ms),
    emit: (method, ...args) => view.emit(method, ...args),
    setResult: (method, result) => view.fake.setResult(method, result),
  };
}

export type Step = (d: Driver) => Promise<void>;
/** The page's clock (the fake one), not the test's. */
export const pageNow = (win: Win): number => win.Date.now();
export const sleepTick = async (d: Driver): Promise<void> => {
  for (let i = 0; i < 3; i++) await d.view.settle();
};

/** A scenario: the page it opens and the interactions it runs. */
export interface Scenario {
  page?: PageOpts;
  draw?: boolean;
  run: Step;
}
