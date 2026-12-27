// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab as a whole (legacy project-worktrees-view.js:
// renderProjectWorktreesTab, paintWorktreesTab, paintWorktreeList, wtPaintTabs,
// applyWorktreeSessionCounts and the window focus refresh): scenarios that drive
// the tab the way the page does, through the globals it publishes. The legacy
// capture (worktrees-tab.capture.test.ts) and the React side
// (src/renderer/views/worktrees/worktrees-tab.golden.test.tsx) run the same
// scenarios on the same page and record the same things: the view's normalized
// HTML, the window.api calls, the menus shown and the dialogs opened (stand-ins
// recorded by name), and the tab's state.
// Made-up demo data only.

export const NOW = Date.UTC(2026, 0, 1, 15, 30);
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
export const HOME = '/home/demo';
const SHOP = `${HOME}/projects/shop`;
const WEB = `${HOME}/projects/web`;

type Wt = Record<string, unknown> & { path: string };
const wt = (fields: Wt): Wt => ({ exists: true, attached: false, kind: 'classic', dirty: false, ahead: 0, ...fields });

const shopWorktrees: Wt[] = [
  wt({ path: SHOP, branch: 'main', isMain: true, kind: 'main', attached: true, lastCommit: { time: Date.parse(ago(60)), subject: 'Ship <it>' } }),
  wt({ path: `${SHOP}.worktrees/feat-cart`, branch: 'feat/cart', kind: 'axiboard', attached: true, dirty: true, ahead: 2, created: ago(300), modified: ago(30) }),
  wt({ path: `${HOME}/.claude/worktrees/review`, branch: 'review-9', kind: 'claude', locked: true, lockReason: 'in "use"' }),
  wt({ path: `${SHOP}.worktrees/gone`, branch: 'old/gone', exists: false, prunableReason: 'gitdir file points to non-existent location' }),
  wt({ path: `${HOME}/.codex/worktrees/ab12/shop`, branch: null, head: 'abcdef1234567890', detached: true, kind: 'codex' }),
];
const webWorktrees: Wt[] = [wt({ path: WEB, branch: 'trunk', isMain: true, kind: 'main', attached: true }), wt({ path: `${WEB}.worktrees/fix`, branch: 'fix/<login>', dirty: true })];

export const REPO_SHOP = { id: `${SHOP}/.git`, name: 'shop', mainPath: SHOP, nested: false, attachedFolders: [SHOP], worktrees: shopWorktrees };
export const REPO_WEB = { id: `${WEB}/.git`, name: 'web', mainPath: WEB, nested: false, attachedFolders: [WEB], worktrees: webWorktrees };
export const REPO_BROKEN = { id: `${HOME}/projects/lib/.git`, name: 'lib', mainPath: `${HOME}/projects/lib`, nested: true, worktrees: [], error: 'fatal: not a <repository>' };

export const SETTINGS = { sortOrder: 'default', collapsedGroups: [] as string[] };

export function projectOf(id: string): Record<string, unknown> {
  return { id, root: SHOP, folders: [{ path: SHOP }, { path: WEB }, { path: `${SHOP}.worktrees/feat-cart` }] };
}

const ok = (repositories: unknown[], settings: unknown = SETTINGS) => ({ ok: true, repositories, settings, homeDir: HOME });

/** What the driver lets a scenario do; each side implements it on its page. */
export interface Driver {
  /** The answers of window.api.getProjectWorktrees, one per call (the last one repeats). */
  answers(list: unknown[]): void;
  /** renderProjectWorktreesTab(project, #git-workspace-view) for the scenario's project. */
  render(): Promise<void>;
  /** applyWorktreeSessionCounts(project). */
  sessionCounts(): Promise<void>;
  /** Mutate the tab's state (wtTabState(project.id)). */
  state(fn: (state: Record<string, unknown>) => void): void;
  /** Which tab and Git view the page says are on screen. */
  screen(tab: string, view: string): void;
  click(selector: string): Promise<void>;
  input(selector: string, value: string): Promise<void>;
  change(selector: string, value: string): Promise<void>;
  contextmenu(selector: string): Promise<void>;
  /** A window focus event. */
  focus(): Promise<void>;
  /** Run a menu item recorded last by its label (its onClick). */
  menuClick(label: string): Promise<void>;
  /** Wait for promises. */
  settle(): Promise<void>;
  snap(label: string): void;
}

export interface Scenario {
  run(d: Driver): Promise<void>;
}

const flush = async (d: Driver) => {
  await d.settle();
  await d.settle();
};

export const SCENARIOS: Record<string, Scenario> = {
  'first-load-one-repository': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      d.snap('loading');
      await flush(d);
      d.snap('painted');
    },
  },
  'first-load-error': {
    async run(d) {
      d.answers([{ ok: false, error: 'git <failed>' }]);
      await d.render();
      await flush(d);
      d.snap('error');
    },
  },
  'first-load-error-default-text': {
    async run(d) {
      d.answers([{ ok: false }]);
      await d.render();
      await flush(d);
      d.snap('error');
    },
  },
  'no-repositories': {
    async run(d) {
      d.answers([ok([])]);
      await d.render();
      await flush(d);
      d.snap('empty');
      await d.click('[data-act="attach-folder"]');
      d.snap('attach');
    },
  },
  'second-render-paints-at-once': {
    async run(d) {
      d.answers([ok([REPO_SHOP]), ok([REPO_SHOP, REPO_WEB])]);
      await d.render();
      await flush(d);
      await d.render();
      d.snap('painted-from-state');
      await flush(d);
      d.snap('reloaded');
    },
  },
  'search-and-nothing-matches': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.input('#wt-search', 'feat');
      d.snap('feat');
      await d.input('#wt-search', 'zzz<');
      d.snap('nothing');
      await d.input('#wt-search', '');
      d.snap('cleared');
    },
  },
  'filter-then-show-all': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.change('#wt-filter', 'locked');
      d.snap('locked');
      await d.change('#wt-filter', 'running');
      d.snap('running-empty');
      await d.click('[data-act="show-all"]');
      d.snap('all');
      await d.input('#wt-search', 'feat');
      await d.change('#wt-filter', 'running');
      d.snap('running-matching');
    },
  },
  'sort-saves': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.change('#wt-sort', 'nameDesc');
      d.snap('name-desc');
      await d.render();
      d.snap('repainted');
      await flush(d);
    },
  },
  'collapse-and-expand': {
    async run(d) {
      d.answers([ok([REPO_SHOP, REPO_WEB], { sortOrder: 'default', collapsedGroups: [REPO_WEB.id] })]);
      d.state((s) => {
        s.selectedRepos = [`${HOME}/projects/shop`, `${HOME}/projects/web`];
        s.selectedRepo = `${HOME}/projects/shop`;
      });
      await d.render();
      await flush(d);
      d.snap('web-collapsed');
      await d.click('.wt-repo[data-repo="0"] [data-act="toggle"]');
      d.snap('shop-collapsed');
      await d.click('.wt-repo[data-repo="1"] [data-act="toggle"]');
      d.snap('web-open');
    },
  },
  'repository-tabs': {
    async run(d) {
      d.answers([ok([REPO_SHOP, REPO_WEB, REPO_BROKEN])]);
      await d.render();
      await flush(d);
      d.snap('first-only');
      await d.click('.gg-repo-check[data-index="1"]');
      d.snap('shop-and-web');
      await d.click('.gg-repo-check[data-index="0"]');
      d.snap('web-only');
      await d.click('.gg-repo-check[data-index="1"]');
      d.snap('last-stays');
      await d.click('.gg-repo-name[data-index="2"]');
      d.snap('broken-only');
      await d.click('.gg-repo-name[data-index="2"]');
      d.snap('same-again');
      // New is disabled now (only the broken repository shown): its markup says so. Not clicked: a
      // click dispatched on a disabled button reaches a DOM onclick in jsdom but never React (nor a user).
      d.snap('new-disabled');
    },
  },
  'selection-from-another-view': {
    async run(d) {
      d.answers([ok([REPO_SHOP, REPO_WEB])]);
      d.state((s) => {
        s.selectedRepo = `${HOME}/projects/web`;
        s.selectedRepos = [];
      });
      await d.render();
      await flush(d);
      d.snap('web');
    },
  },
  'top-buttons-one-repository': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.click('#wt-new');
      await d.click('#wt-merged');
      await d.click('#wt-prune');
      await d.click('#wt-settings');
      d.snap('dialogs');
      await d.click('.wt-repo [data-act="repo-new"]');
      d.snap('repo-new');
    },
  },
  'top-buttons-several-repositories': {
    async run(d) {
      d.answers([ok([REPO_SHOP, REPO_WEB, REPO_BROKEN])]);
      d.state((s) => {
        s.selectedRepos = [`${HOME}/projects/shop`, `${HOME}/projects/web`, `${HOME}/projects/lib/.git`];
      });
      await d.render();
      await flush(d);
      await d.click('#wt-merged');
      d.snap('merged-picker');
      await d.menuClick('web');
      d.snap('merged-web');
      await d.click('#wt-prune');
      await d.menuClick('shop');
      d.snap('prune-shop');
    },
  },
  'row-buttons-and-menus': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.click('.wt-row[data-wt="w1"] [data-act="session"]');
      await d.click('.wt-row[data-wt="w1"] [data-act="more"]');
      await d.click('.wt-row[data-wt="w0"] [data-act="more"]');
      await d.contextmenu('.wt-row[data-wt="w2"]');
      await d.click('.wt-repo [data-act="repo-more"]');
      d.snap('menus');
      await d.click('.wt-row[data-wt="w1"] [data-act="changes"]');
      await d.click('.wt-row[data-wt="w1"] [data-act="open"]');
      await flush(d);
      d.snap('changes-and-open');
    },
  },
  'open-fails-shows-a-notice-then-dismiss': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.click('.wt-row[data-wt="w0"] [data-act="open"]');
      await flush(d);
      d.snap('notice');
      await d.click('#wt-notice .wt-notice-close');
      d.snap('dismissed');
    },
  },
  'refresh-with-notice-then-error': {
    async run(d) {
      d.answers([ok([REPO_SHOP]), ok([REPO_SHOP, REPO_WEB]), { ok: false, error: 'lost <it>' }]);
      await d.render();
      await flush(d);
      await d.click('#wt-refresh');
      d.snap('busy');
      await flush(d);
      d.snap('refreshed');
      await d.click('#wt-refresh');
      await flush(d);
      d.snap('error-notice');
      await d.click('#wt-notice .wt-notice-close');
      d.snap('error-dismissed');
    },
  },
  'notice-kept-across-a-full-paint': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      await flush(d);
      await d.click('.wt-row[data-wt="w0"] [data-act="open"]');
      await flush(d);
      await d.render();
      d.snap('notice-again');
      await flush(d);
      await d.click('#wt-notice .wt-notice-close');
      d.snap('dismissed');
    },
  },
  'session-counts': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.sessionCounts();
      d.snap('nothing-yet');
      await d.render();
      await flush(d);
      await d.input('#wt-search', 'cart');
      d.state((s) => {
        s.query = 'review';
      });
      await d.sessionCounts();
      d.snap('repainted-list');
      d.state((s) => {
        s.dialogOpen = true;
        s.query = '';
      });
      await d.sessionCounts();
      d.snap('dialog-open');
      d.state((s) => {
        s.dialogOpen = false;
      });
      d.screen('git', 'changes');
      await d.sessionCounts();
      d.snap('other-view');
    },
  },
  'window-focus-refreshes': {
    async run(d) {
      d.answers([ok([REPO_SHOP]), ok([REPO_SHOP, REPO_WEB])]);
      await d.render();
      await flush(d);
      await d.focus();
      await flush(d);
      d.snap('refreshed');
      d.state((s) => {
        s.dialogOpen = true;
      });
      await d.focus();
      await flush(d);
      d.snap('dialog-open');
      d.state((s) => {
        s.dialogOpen = false;
      });
      d.screen('files', 'worktrees');
      await d.focus();
      await flush(d);
      d.snap('other-tab');
    },
  },
  'a-reload-for-another-view-paints-nothing': {
    async run(d) {
      d.answers([ok([REPO_SHOP])]);
      await d.render();
      d.screen('git', 'changes');
      await flush(d);
      d.snap('not-painted');
      d.screen('git', 'worktrees');
      await d.focus();
      await flush(d);
      d.snap('painted');
    },
  },
};
