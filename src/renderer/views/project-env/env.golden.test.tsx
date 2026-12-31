// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Preload tab of a project page (project-env-view.js) against its React
// rewrite: the sidebar of local.sh files (project folder, then attached
// folders), the rules, the load order, the editor (a ViewerPanel, wrapped:
// here a recording stand-in), create, ignore in this clone, errors.
// Goldens: testing/golden/r14/__goldens__/env-*.json, captured from the legacy
// view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/project-env/env.golden.test.tsx
/// <reference types="node" />
import { test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { must } from '../../../../testing/must';
import { golden } from '../../../../testing/golden-api';

// R23e: EnvTab imports what it uses; the world's stubs on window stand for it.
vi.mock('../../ui/icons', async (actual) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await actual()) }, ['PICONS']));
vi.mock('../viewer/viewer-panel', async (actual) => (await import('../../../../testing/window-forward')).valuesFromWindow({ ...(await actual()) }, ['ViewerPanel']));
vi.mock('../files-common/paths', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['filesRoots']) }));
vi.mock('../project-files/files-tab', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['bindFilesDivider']) }));
vi.mock('../project-page/settings', async (actual) => ({ ...(await actual()), ...(await import('../../../../testing/window-forward')).callsToWindow(['shortPathLabel']) }));
vi.mock('../projects/helpers-island', async (actual) => (await import('../../../../testing/window-forward')).projectHelpersFromWindow(await actual()));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r14/__goldens__');
const skip = !!golden.missingDeps();
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);

const ROOT = '/home/user/demo-shop';
const PROJECT = {
  id: 'p1',
  name: 'Demo <shop>',
  root: ROOT,
  folders: [
    { path: '/home/user/libs', mode: 'folder' },
    { path: '/home/user/demo-shop-wt', mode: 'worktree' },
    { path: '/home/user/"quoted"', mode: 'folder' },
  ],
};

/** What projects-view.js, project-files-view.js and viewer-panel.js give the tab, recording into `log`. */
export function envGlobals(log: unknown[][]) {
  // The order the golden holds: by code unit, as sort() without a function does.
  const byCodeUnit = (a: string, b: string) => Number(a > b) - Number(a < b);
  class ViewerPanel {
    filePath: string | null = null;
    host: HTMLElement;
    constructor(host: HTMLElement, options: Record<string, unknown>) {
      this.host = host;
      log.push(['panel', Object.keys(options).sort(byCodeUnit)]);
    }
    open(title: string, filePath: string, content: string) {
      this.filePath = filePath;
      log.push(['open', title, filePath, content]);
      this.host.textContent = `editing ${filePath}`;
    }
    confirmLeave() {
      log.push(['confirmLeave', this.filePath]);
      return Promise.resolve(true);
    }
  }
  return {
    ViewerPanel,
    PICONS: new Proxy({}, { get: (_t, name) => (size: number) => `<i class="icon-${String(name)}-${size}"></i>` }),
    filesRoots: (project: typeof PROJECT) => {
      const roots: Record<string, unknown>[] = [{ path: project.root, label: 'Project', kind: 'project' }];
      for (const folder of project.folders) roots.push({ path: folder.path, label: folder.path.split('/').pop(), kind: folder.mode === 'worktree' ? 'worktree' : 'folder', folder });
      return roots;
    },
    bindFilesDivider: (project: typeof PROJECT) => {
      log.push(['divider', project.id]);
    },
    findTreeProject: (id: string) => (id === PROJECT.id ? PROJECT : null),
    selectedProject: () => PROJECT,
    shortPathLabel: (p: string) => p.replace('/home/user', '~'),
  };
}

type Known = { path: string; exists?: boolean; filePath?: string; gitIgnored?: boolean };
const entries = (): { ok: boolean; entries: Known[] } => ({
  ok: true,
  entries: [
    { path: ROOT, exists: true, filePath: `${ROOT}/local.sh`, gitIgnored: true },
    { path: '/home/user/libs', exists: false },
    { path: '/home/user/demo-shop-wt', exists: true, filePath: '/home/user/demo-shop-wt/local.sh', gitIgnored: false },
    { path: '/home/user/"quoted"', exists: false },
  ],
});

export function scenarios() {
  let created = false;
  let excluded = false;
  // The sessions to restart are main's to say (StaleSessions.test.tsx has them): none here.
  const readOverviewSource = () => Promise.resolve({ state: 'ready', readAt: NOW, value: { sessions: [], openCode: 0, unread: [] } });
  /** An entry as the create and the exclude done so far leave it. */
  const current = (e: Known): Known => {
    if (e.path === '/home/user/libs' && created) return { ...e, exists: true, filePath: '/home/user/libs/local.sh', gitIgnored: true };
    return e.path === '/home/user/demo-shop-wt' && excluded ? { ...e, gitIgnored: true } : e;
  };
  return {
    typical: {
      readOverviewSource,
      projectEnvFiles: () => Promise.resolve({ ok: true, entries: entries().entries.map(current) }),
      readProjectFile: (dir: string) => Promise.resolve(dir === '/home/user/"quoted"' ? { ok: false, error: 'Cannot <read>.' } : { ok: true, content: `export A=1 # ${dir}`, filePath: `${dir}/local.sh` }),
      createProjectEnvFile: (_id: string, dir: string) => {
        if (dir === '/home/user/libs') {
          created = true;
          return Promise.resolve({ ok: true });
        }
        return Promise.resolve({ ok: false, error: 'No write access.' });
      },
      excludeProjectEnvFile: () => {
        excluded = true;
        return Promise.resolve({ ok: true });
      },
    },
    failing: {
      readOverviewSource,
      projectEnvFiles: () => Promise.reject(new Error('main is busy')),
    },
  };
}

export interface View {
  document: Document;
  fake: { take(): { method: string; args: unknown[] }[] };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  run(fn: (win: Record<string, unknown>) => unknown): Promise<unknown>;
}

function shot(view: View, log: unknown[][]) {
  return { html: view.html('#ws-body'), bodyClass: must(view.document.getElementById('ws-body')).className, panel: log.splice(0), calls: view.fake.take() };
}

/** Draws the tab into the page's body again, through the function the harness put on window. */
const drawTab = (view: View): Promise<unknown> =>
  view.run((win) => {
    const draw = win.renderEnvTab;
    if (typeof draw !== 'function') throw new Error('the harness published no renderEnvTab');
    return Reflect.apply(draw, undefined, [PROJECT, must(view.document.getElementById('ws-body'))]);
  });

export async function scenario(view: View, log: unknown[][], name: string) {
  const out: Record<string, unknown> = {};
  await drawTab(view);
  out.loaded = shot(view, log);
  if (name !== 'typical') return out;
  await view.click('.ws-env-open[data-path="/home/user/demo-shop-wt"]');
  out.openedWorktree = shot(view, log);
  await view.click('.ws-env-exclude');
  out.excluded = shot(view, log);
  await view.click('.ws-env-create[data-path="/home/user/libs"]');
  out.created = shot(view, log);
  await view.click('.ws-env-create[data-path="/home/user/&quot;quoted&quot;"]').catch(() => view.click('.ws-env-row.missing .ws-env-create'));
  out.createFailed = shot(view, log);
  await drawTab(view);
  out.drawnAgain = shot(view, log);
  return out;
}

const HTML = '<!doctype html><html><body><div id="project-viewer"><div id="ws-body"></div></div></body></html>';
const reactEntry = path.join(import.meta.dirname, 'EnvTab.tsx');
for (const name of ['typical', 'failing'] as const) {
  test(`env tab React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const log: unknown[][] = [];
    const { renderEnv } = await import('../../../../testing/page-names/views/project-env/EnvTab');
    const react: View & { unmount(): Promise<void> } = await renderEnv(golden, { page: 'index', html: HTML, results: scenarios()[name], time: NOW, globals: envGlobals(log) });
    const out = await scenario(react, log, name);
    await react.unmount();
    golden.matchGolden(`env-${name}`, out, { dir: GOLDENS });
  });
}
