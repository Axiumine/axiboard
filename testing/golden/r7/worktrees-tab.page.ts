// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page both sides of the Worktrees tab golden run on (worktrees-tab.fixtures.ts):
// index.html's supporting scripts, the page globals the tab reads (which project
// and view are on screen, the menu, the dialogs, recorded by name) and the driver
// over a golden env (loadLegacy's, or renderReact's on top of it).
/// <reference types="node" />
/// <reference lib="dom" />
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { NOW, projectOf } from './worktrees-tab.fixtures';
import type { Driver } from './worktrees-tab.fixtures';
import type { GoldenPage } from '../../golden-api';
import { fieldOf, fieldsIn, isList, isObject } from '../../../src/common/unknown-values';
import { callPage, dataOf, globalsScript } from '../read';

const SUPPORT = ['session-config.js', 'utils.js', 'repo-colors.js', 'repo-selection.js', 'action-icons.js', 'icons.js'];

/** The page: the supporting scripts, then `own` (the legacy tab's files, or none for the React side). */
export function pageHtml(own: string[]): string {
  const scripts = [...SUPPORT, ...own].map((src) => `<script src="${src}"></script>`).join('');
  return `<!doctype html><html><body>${scripts}</body></html>`;
}

const load = createRequire(import.meta.url);

export const LEGACY_SCRIPTS = ['git-repo-tabs.js', 'project-worktrees-view.js'];

/** What projects-view.js gives the tab, run before the scripts. */
export function beforeScripts(env: { dom: { getInternalVMContext(): vm.Context } }): void {
  const context = env.dom.getInternalVMContext();
  // PICONS, pathBasename and isPathInside, which projects-view.js declared: the typed ones of src/renderer/views/projects (R20a).
  new vm.Script(globalsScript(load('../../r20a-islands-classic.js'), ['PICONS', 'pathBasename', 'isPathInside'])).runInContext(context);
  // projects-view.js's dialogListHtml left the file with R16's project flows (now the island's facade,
  // views/worktrees/worktrees-dialogs.tsx): the page gets the same function as a classic script.
  new vm.Script(DIALOG_LIST_HTML).runInContext(context);
}

/** projects-view.js's dialogListHtml as it was, word for word (it calls utils.js's escapeHtml when called). */
const DIALOG_LIST_HTML = `function dialogListHtml(lines, max = 8) {
  const shown = lines.slice(0, max);
  const more = lines.length - shown.length;
  return \`<div class="np-tree mono done-running-list">\${shown.map(n => \`<span class="np-tree-item">\${escapeHtml(n)}</span>\`).join('')}\${more > 0 ? \`<span class="np-tree-item"><em>+ \${more} more</em></span>\` : ''}</div>\`;
}`;

export const TIME = NOW;

/** The dialogs and page actions the tab opens, recorded by name instead of run. */
const STAND_INS = ['wtCreateDialog', 'wtMergedDialog', 'wtPruneDialog', 'wtSettingsDialog', 'wtChangesDialog', 'attachFolderAsk', 'selectSession', 'showNewSessionDialog', 'knOpenImpact'];

interface MenuItem {
  label?: string;
  head?: string;
  sep?: boolean;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  muted?: boolean;
  submenu?: MenuItem[];
  onClick?: () => unknown;
}

const describe = (items: MenuItem[]): unknown[] =>
  items.map((item) => ({
    ...(item.head !== undefined ? { head: item.head } : {}),
    ...(item.sep ? { sep: true } : {}),
    ...(item.label !== undefined ? { label: item.label } : {}),
    ...(item.hint ? { hint: item.hint } : {}),
    ...(item.disabled ? { disabled: true } : {}),
    ...(item.danger ? { danger: true } : {}),
    ...(item.muted ? { muted: true } : {}),
    ...(item.submenu ? { submenu: describe(item.submenu) } : {}),
  }));

const plain = (value: unknown): unknown => (value === undefined ? '(undefined)' : JSON.parse(JSON.stringify(value)));

/** Where an element is: the row of a worktree, else that of a repository, else nowhere to say. */
function placeOf(el: Element): string {
  const row = el.closest('[data-wt]');
  if (row) return `@${row.getAttribute('data-wt')}`;
  const repo = el.closest('[data-repo]');
  return repo ? `@repo${repo.getAttribute('data-repo')}` : '';
}

/** An element as a short name: its id, or its data-act and the row it is in. */
function nameOf(el: Element | null | undefined): string | null {
  if (!el) return null;
  if (el.id) return `#${el.id}`;
  return `${dataOf(el).act || el.localName}${placeOf(el)}`;
}

/** What the driver uses of a golden env (loadLegacy's, or renderReact's on top of it). */
export type GoldenEnv = Pick<GoldenPage, 'window' | 'document' | 'fake' | 'html' | 'click' | 'input' | 'change' | 'dispatch' | 'run' | 'settle'>;

const hasEntries = (value: unknown): value is { entries(): Iterable<[unknown, unknown]> } => isObject(value) && typeof value.entries === 'function';
/** The entries of a Map of this window or of the page; none where there is none. */
const entriesOf = (value: unknown): [unknown, unknown][] => (hasEntries(value) ? [...value.entries()] : []);

/** The answers of getProjectWorktrees for the env's fake api: set per scenario. */
export function createAnswers(): { list: unknown[]; next(): unknown } {
  const answers = {
    list: [] as unknown[],
    next(): unknown {
      const answer = answers.list.length > 1 ? answers.list.shift() : answers.list[0];
      return JSON.parse(JSON.stringify(answer ?? null));
    },
  };
  return answers;
}

export function results(answers: { next(): unknown }): Record<string, unknown> {
  return {
    getProjectWorktrees: () => Promise.resolve(answers.next()),
    openPath: (p: string) => Promise.resolve(p.endsWith('/shop') ? { error: 'No such <folder>' } : { ok: true }),
    writeClipboard: () => Promise.resolve({ ok: true }),
    setWorktreeSettings: () => Promise.resolve({ ok: true }),
    getWorktreeChanges: () => Promise.resolve({ ok: true }),
  };
}

/**
 * The driver for one scenario on `env`, for the project `projectId`. The steps
 * recorded by snap() are in `steps`.
 */
export function createDriver(env: GoldenEnv, projectId: string, answers: { list: unknown[] }): { driver: Driver; steps: unknown[] } {
  const win = env.window;
  const project = projectOf(projectId);
  const screen = { tab: 'git', view: 'worktrees' };
  const effects: unknown[] = [];
  let lastMenu: MenuItem[] | null = null;
  const steps: unknown[] = [];

  Object.assign(win, {
    selectedProject: () => project,
    projectTab: () => screen.tab,
    projectGitView: () => screen.view,
    launchTargetFor: (p: { id: string }) => ({ projectId: p.id, projectPath: '/home/demo/projects/shop', trackId: 't1' }),
    showContextMenu: (items: MenuItem[], position?: { anchor?: Element; x?: number; y?: number }) => {
      lastMenu = items;
      effects.push({ menu: describe(items), at: position?.anchor ? nameOf(position.anchor) : { x: position?.x, y: position?.y } });
    },
  });
  for (const name of STAND_INS) {
    Object.assign(win, {
      [name]: (...args: unknown[]) => {
        effects.push({
          [name]: args.map((arg) => {
            if (isObject(arg) && 'folders' in arg) return 'PROJECT';
            if (isObject(arg) && typeof arg.name === 'string' && arg.name) return `repo:${arg.name}`;
            if (isObject(arg) && typeof arg.path === 'string' && arg.path) return `wt:${arg.path}`;
            return plain(arg);
          }),
        });
        return Promise.resolve(null);
      },
    });
  }

  const body = env.document.createElement('div');
  body.id = 'git-workspace-view';
  env.document.body.appendChild(body);

  const state = (): Record<string, unknown> => fieldsIn(callPage(win, 'wtTabState', projectId));

  const driver: Driver = {
    answers(list) {
      answers.list.splice(0, answers.list.length, ...list);
    },
    async render() {
      await env.run((w) => {
        callPage(w, 'renderProjectWorktreesTab', project, body);
      });
    },
    async sessionCounts() {
      await env.run((w) => {
        callPage(w, 'applyWorktreeSessionCounts', project);
      });
    },
    state(fn) {
      fn(state());
    },
    screen(tab, view) {
      screen.tab = tab;
      screen.view = view;
    },
    async click(selector) {
      await env.click(selector);
    },
    async input(selector, value) {
      await env.input(selector, value);
    },
    async change(selector, value) {
      await env.change(selector, value);
    },
    async contextmenu(selector) {
      await env.dispatch(selector, 'contextmenu', { clientX: 12, clientY: 34 }, 'MouseEvent');
    },
    async focus() {
      await env.run((w) => {
        w.dispatchEvent(new w.Event('focus'));
      });
    },
    async menuClick(label) {
      const item = lastMenu?.find((entry) => entry.label === label);
      if (!item?.onClick) throw new Error(`no menu item ${label}`);
      await env.run(() => {
        item.onClick?.();
      });
    },
    async settle() {
      await env.settle();
    },
    snap(label) {
      const s = state();
      steps.push({
        label,
        className: body.className,
        html: env.html('#git-workspace-view'),
        calls: env.fake.take(),
        effects: effects.splice(0),
        state: plain({
          selectedRepo: s.selectedRepo,
          selectedRepos: s.selectedRepos,
          query: s.query,
          filter: s.filter,
          notice: s.notice,
          settings: s.settings,
          dialogOpen: s.dialogOpen,
          tabsHtml: s.tabsHtml,
          rows: entriesOf(s.rows).map(([key, row]) => `${String(key)}:${String(fieldOf(fieldOf(row, 'wt'), 'path'))}`),
          repositories: isList(s.repositories) ? s.repositories.map((r) => fieldOf(r, 'name')) : null,
        }),
        // nosemgrep: ajinabraham.njsscan.generic.logic_bypass.node_logic_bypass -- compares two DOM nodes of a golden test's page, and decides no access
        focus: nameOf(env.document.activeElement === env.document.body ? null : env.document.activeElement),
      });
    },
  };
  return { driver, steps };
}
