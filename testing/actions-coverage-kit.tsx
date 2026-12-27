// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the coverage tests of the Actions views share: the views the tab calls outside its folder (pageDeps) as plain
// stand-ins, and a window.api made of canned answers whose calls a test can read.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { ActionsApi } from './actions-api-names';
import { pageDeps } from '../src/renderer/views/actions/page-deps';
import type { ActionsPageDeps } from '../src/renderer/views/actions/page-deps';
import { ActionsTabController } from '../src/renderer/views/actions/tab/controller';
import type { Workflow } from '../src/renderer/views/actions/tab/types';
import { partly } from './stand-in';
import { callable } from './must';

export type Api = ActionsApi;
export interface Project {
  id: string;
  name: string;
  root: string;
  folders: { path: string }[];
}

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
  const mocks: Record<string, Mock> = {};
  for (const [name, value] of Object.entries(results)) {
    mocks[name] = vi.fn(typeof value === 'function' ? callable(value) : () => Promise.resolve(value));
  }
  Object.assign(window, { api: mocks });
  const kit: Kit = { api: partly<Api>(mocks), menus: [], web: [], filterMenus: [], restore: () => {} };
  Object.assign(pageDeps, {
    showContextMenu: (items: Kit['menus'][number]) => {
      kit.menus.push(items);
    },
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
    openWebPagePanel: (options: { url: string; title: string }) => {
      kit.web.push(options);
    },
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
    Reflect.deleteProperty(window, 'api');
    for (const menu of kit.filterMenus) menu.remove();
  };
  return kit;
}

export const REPO_PATH = '/home/user/demo-shop';
let controllers = 0;

export const ciWorkflow = (extra: Partial<Workflow> = {}): Workflow => ({
  id: 11,
  name: 'CI',
  path: '.github/workflows/ci.yml',
  file: 'ci.yml',
  state: 'active',
  dynamic: false,
  url: 'https://github.com/acme/widgets/blob/main/.github/workflows/ci.yml',
  ...extra,
});

/**
 * A tab controller on one repository whose workflows were read, that never reads by itself (the tab is not "on screen"),
 * as the dialogs and the menus need it.
 */
export function readyController(options: { canWrite?: boolean; workflows?: Workflow[] } = {}): ActionsTabController {
  const { canWrite = true, workflows = [ciWorkflow()] } = options;
  const ctl = new ActionsTabController({ id: `ready-${++controllers}`, folders: [{ path: REPO_PATH }] });
  ctl.state.repositories = [{ path: REPO_PATH }];
  ctl.state.selectedRepo = REPO_PATH;
  ctl.mounted = true;
  ctl.isActive = () => false;
  const data = ctl.repoData(REPO_PATH);
  data.repo = { nameWithOwner: 'acme/widgets', host: 'github.com', owner: 'acme', repo: 'widgets', canWrite, isAdmin: false, defaultBranch: 'main' };
  data.workflows.data = { workflows, lockfile: false };
  return ctl;
}
