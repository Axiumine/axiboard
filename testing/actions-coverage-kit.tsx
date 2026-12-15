// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the coverage tests of the Actions views share: the views the tab calls outside its folder (pageDeps) as plain
// stand-ins, and a window.api made of canned answers whose calls a test can read.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { pageDeps } from '../src/renderer/views/actions/page-deps';
import type { ActionsPageDeps } from '../src/renderer/views/actions/page-deps';

export type Api = Record<string, Mock>;
export interface Project { id: string; name: string; root: string; folders: { path: string }[] }

export interface Kit {
  /** The calls of the canned window.api, by method. */
  api: Api;
  /** The items of every context menu the views opened, the last one last. */
  menus: { label?: string; sep?: boolean; danger?: boolean; disabled?: boolean; onClick?: () => void }[][];
  /** The pages opened in the web panel. */
  web: { url: string; title: string }[];
  /** Where the filter menus are drawn. */
  filterMenus: HTMLElement[];
  restore(): void;
}

const saved: ActionsPageDeps = { ...pageDeps };

/**
 * Puts stand-ins in pageDeps for the views the Actions tab calls, and a window.api that answers from `results`
 * (a value, or a function of the call's arguments, per method).
 */
export function installKit(project: Project, results: Record<string, unknown> = {}): Kit {
  const api: Api = {};
  for (const [name, value] of Object.entries(results)) {
    api[name] = vi.fn(typeof value === 'function' ? value as (...args: unknown[]) => unknown : () => Promise.resolve(value));
  }
  (window as unknown as { api: Api }).api = api;
  const kit: Kit = { api, menus: [], web: [], filterMenus: [], restore: () => {} };
  Object.assign(pageDeps, {
    showContextMenu: (items: Kit['menus'][number]) => { kit.menus.push(items); },
    selectedProject: () => ({ id: project.id }),
    projectTab: () => 'git',
    projectGitView: () => 'actions',
    setProjectGitView: () => {},
    renderProjectGitWorkspace: () => {},
    gitTabState: () => ({ selectedRepo: null }),
    gitGraphState: () => ({ selectedRepo: null }),
    prTabState: () => ({ selectedRepo: null }),
    prSavedRemote: () => null,
    prSaveRemote: () => {},
    prRelative: (iso: string | null | undefined) => (iso ? 'a while ago' : ''),
    prRepoPaths: (p: { folders?: { path: string }[] }) => (p.folders || []).map((f) => f.path),
    prSameSet: (a: string[], b: string[]) => a.join('|') === b.join('|'),
    prLoadRepositories: (p: { folders?: { path: string }[] }, state: { repositories: { path: string }[] | null }) => {
      state.repositories = (p.folders || []).map((f) => ({ path: f.path }));
      return Promise.resolve();
    },
    prCloseFilterMenu: () => {
      for (const menu of kit.filterMenus) menu.remove();
      kit.filterMenus.length = 0;
    },
    openWebPagePanel: (options: { url: string; title: string }) => { kit.web.push(options); },
    prOpenCheckMenu: (_button: HTMLElement, id: string, fill: (menu: HTMLElement) => void) => {
      const menu = document.createElement('div');
      menu.id = id;
      document.body.appendChild(menu);
      kit.filterMenus.push(menu);
      fill(menu);
      return menu;
    },
  });
  kit.restore = () => {
    Object.assign(pageDeps, saved);
    delete (window as unknown as { api?: Api }).api;
    for (const menu of kit.filterMenus) menu.remove();
  };
  return kit;
}
