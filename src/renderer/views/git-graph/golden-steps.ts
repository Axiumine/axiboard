// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The interactions of the Git Graph tab's goldens, by the name golden-scenarios.ts gives them (golden-drive.ts runs them).
import { invoke } from '../../../../testing/git-graph/kit';
import { API, ASSETS, LINEAR, SHOP, graphOf, hashOf } from './golden-scenarios';
import type { Driver } from './golden-drive';

/** The body the tab is drawn into, as the page's git workspace gives it. */
export const ROOT = '#r12-git-root';

export type Step = (d: Driver) => Promise<void>;

export const commitRow = (id: string, tag?: string) => `.gg-tbody .gg-row[data-gg-hash="${tag ? tag + ':' : ''}${hashOf(id)}"]`;

export const STEPS: Record<string, Step> = {
  load: async (d) => {
    await d.snap('loaded');
  },

  stashes: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-tbody .gg-row[data-gg-kind="stash"]');
    await d.snap('stash row opened');
    await d.key('h', { ctrlKey: true });
    await d.snap('scroll to head');
    await d.key('s', { ctrlKey: true });
    await d.key('s', { ctrlKey: true, shiftKey: true });
    await d.snap('scroll to stashes');
  },

  // The Uncommitted Changes open as the Changes of their repository; they
  // expand over the History and come back (Escape, or the same button), move
  // to a window of their own, and the branch they are on has its Pull.
  uncommitted: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-tbody .gg-row[data-gg-kind="uncommitted"]');
    await d.snap('uncommitted opened');
    await d.click('#gg-uncommitted-max');
    await d.snap('expanded over the History');
    await d.key('Escape');
    await d.snap('back among the commits');
    await d.click('#gg-uncommitted-max');
    await d.click('#gg-uncommitted-max');
    await d.snap('expanded and back with its button');
    await d.key('Escape');
    await d.snap('closed');
    await d.click('.gg-tbody .gg-row[data-gg-kind="uncommitted"]');
    d.setResult('openGitChangesWindow', () => Promise.resolve(true));
    await d.click('#gg-uncommitted-window');
    await d.snap('moved to a window of its own');
    d.setResult('runGitGraphAction', () => Promise.resolve({ ok: true, branch: 'main', upstream: 'origin/main' }));
    await d.click('.gg-head-pull');
    await d.snap('pulled');
  },

  errorRetry: async (d) => {
    await d.snap('error');
    d.setResult('getProjectGitGraph', graphOf(LINEAR));
    await d.click('#gg-retry');
    await d.snap('after retry');
  },

  multi: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-repo-name[data-index="1"]');
    await d.snap('only the api');
    await d.click('.gg-repo-check[data-index="0"]');
    await d.snap('shop added again');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('api taken away');
  },

  multiThree: async (d) => {
    await d.snap('loaded');
    await d.click('.gg-repo-check[data-index="2"]');
    await d.snap('assets taken away');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('back to one');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('api again');
  },

  sliceError: async (d) => {
    await d.snap('one repository failed');
    d.setResult('getProjectGitGraph', graphOf([]));
    await d.click('.gg-slice-retry');
    await d.snap('after retry');
  },

  multiToggle: async (d) => {
    await d.snap('one repository');
    await d.click('.gg-repo-check[data-index="1"]');
    await d.snap('two repositories');
    await d.click('.gg-repo-check[data-index="2"]');
    await d.snap('three repositories');
    await d.click('.gg-repo-name[data-index="2"]');
    await d.snap('only the assets');
  },

  multiDetails: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('a9', 'r1'));
    await d.snap('api commit opened');
    await d.click('.gg-details .gg-link[data-gg-hash]');
    await d.snap('parent opened');
    await d.key('Escape');
    await d.snap('closed');
    await d.click(commitRow('a1', 'r0'));
    await d.key('ArrowDown');
    await d.snap('arrow down in the shop');
  },

  multiBranches: async (d) => {
    await d.click('#gg-branches-btn');
    await d.snap('menu open');
    await d.click(`.gg-branches-section-actions button[data-section-act="none"][data-repo="${API}"]`);
    await d.snap('api none');
    await d.click('.gg-branches-tab[data-tab="tags"]');
    await d.snap('tags tab');
    await d.click('.gg-branches-actions button[data-act="none"]');
    await d.snap('every section none');
  },

  details: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('e1'));
    await d.snap('opened');
    await d.click('.gg-details [data-view="list"]');
    await d.snap('list');
    await d.click('.gg-details [data-view="tree"]');
    await d.click('.gg-details .gg-tree-folder');
    await d.snap('folder collapsed');
    await d.click('.gg-details .gg-tree-folder');
    await d.snap('folder expanded');
    await d.click('#gg-details-close');
    await d.snap('closed by the x');
    await d.click(commitRow('d1'));
    await d.snap('another opened');
    await d.click(commitRow('d1'));
    await d.snap('closed by the same row');
    await d.click(commitRow('f2'));
    await d.key('Escape');
    await d.snap('closed by escape');
  },

  detailsDocked: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('e1'));
    await d.snap('docked');
    await d.click('#gg-details-docked [data-view="tree"]');
    await d.snap('tree');
    await d.key('Escape');
    await d.snap('closed');
  },

  detailsError: async (d) => {
    await d.click(commitRow('a1'));
    await d.snap('error in the record');
  },

  detailsRich: async (d) => {
    await d.snap('loaded');
    await d.click(commitRow('b2'));
    await d.snap('opened');
  },

  fileOpen: async (d) => {
    await d.click(commitRow('a1'));
    await d.snap('opened');
    await d.click('.gg-file-row[data-gg-file-path="src/cart/total.js"]');
    await d.snap('file opened');
    await d.click('#gg-file-expand');
    await d.snap('file expanded');
    await d.key('Escape');
    await d.snap('expanded closed by escape');
    await d.click('#gg-file-window');
    await d.snap('file in a window');
    await d.rightClick('.gg-file-row[data-gg-file-path="src/cart/view.js"]');
    await d.snap('file menu');
    await d.menuItem('View File at this Revision');
    await d.snap('file at revision');
    await d.click('.gg-file-row[data-gg-file-path="docs/new name.md"]');
    await d.snap('renamed file');
    await d.click('#gg-file-close');
    await d.snap('file closed');
  },

  arrows: async (d) => {
    await d.click(commitRow('e1'));
    await d.snap('opened');
    await d.key('ArrowDown');
    await d.snap('down, same branch');
    await d.key('ArrowDown');
    await d.snap('down again');
    await d.key('ArrowUp');
    await d.snap('up');
    await d.key('ArrowDown', { shiftKey: true });
    await d.snap('down, other branch of a plain commit');
    await d.key('ArrowDown', { ctrlKey: true });
    await d.snap('ctrl+arrow left alone');
    await d.click(commitRow('e1'));
    await d.key('ArrowDown', { shiftKey: true });
    await d.snap('merge commit, down to the other parent');
    await d.key('ArrowDown');
    await d.key('ArrowUp');
    await d.snap('down and up on the feature branch');
    await d.key('ArrowUp', { shiftKey: true });
    await d.snap('shift+up');
    await d.key('Escape');
    await d.key('ArrowDown');
    await d.snap('closed: arrows scroll the table');
  },

  find: async (d) => {
    await d.key('f', { ctrlKey: true });
    await d.snap('find open');
    await d.input('#gg-find-input', 'the');
    await d.snap('typed the');
    await d.click('#gg-find-next');
    await d.snap('next');
    await d.click('#gg-find-prev');
    await d.snap('previous');
    await d.key('Enter', {}, '#gg-find-input');
    await d.key('Enter', { shiftKey: true }, '#gg-find-input');
    await d.snap('enter and shift+enter');
    await d.input('#gg-find-input', 'Grace');
    await d.snap('by author');
    await d.input('#gg-find-input', 'GRACE');
    await d.click('#gg-find-case');
    await d.snap('case sensitive');
    await d.input('#gg-find-input', 'nothing like this');
    await d.snap('no match');
    await d.click('#gg-find-close');
    await d.snap('closed by the x');
    await d.click('#gg-find-btn');
    await d.snap('open by the toolbar button');
    await d.key('Escape');
    await d.snap('closed by escape');
  },

  findDetails: async (d) => {
    await d.click('#gg-find-btn');
    await d.click('#gg-find-open-details');
    await d.input('#gg-find-input', 'catalog');
    await d.snap('match opens its record');
    await d.key('Escape');
    await d.snap('escape closes the record first');
    await d.key('Escape');
    await d.snap('then the widget');
  },

  loadMore: async (d) => {
    await d.snap('first page');
    await d.scrollToEnd();
    await d.snap('second page');
    await d.scrollToEnd();
    await d.snap('last page');
    await d.scrollToEnd();
    await d.snap('nothing more to load');
  },

  loadMoreButton: async (d) => {
    await d.snap('first page');
    await d.scrollToEnd();
    await d.snap('scrolling does not load');
    await d.click('#gg-load-more');
    await d.snap('second page');
    await d.click('#gg-load-more');
    await d.snap('last page');
  },

  loadMoreMulti: async (d) => {
    await d.snap('first page');
    await d.click('#gg-load-more');
    await d.snap('more of the api');
  },

  refresh: async (d) => {
    await d.snap('loaded');
    await d.emit('onGitGraphRepoChanged', SHOP, { workingTree: true });
    await d.snap('working tree changed');
    await d.emit('onGitGraphRepoChanged', SHOP, {});
    await d.snap('branches changed');
    await d.emit('onGitGraphRepoChanged', ASSETS, { workingTree: true });
    await d.snap('another folder');
    await d.click('#gg-refresh-btn');
    await d.snap('refresh button');
  },

  refreshMulti: async (d) => {
    await d.snap('loaded');
    await d.emit('onGitGraphRepoChanged', API, { workingTree: true });
    await d.snap('api working tree changed');
    await d.emit('onGitGraphRepoChanged', SHOP, {});
    await d.snap('shop changed');
    await d.emit('onGitGraphRepoChanged', ASSETS, {});
    await d.snap('assets not shown');
  },

  stale: async (d) => {
    await d.snap('loaded');
    await d.run((win) => invoke(win, 'gitGraphMarkStale', 'p1'));
    await d.run((win) => invoke(win, 'renderProjectGitWorkspace', d.project, win.document.querySelector(ROOT)));
    await d.snap('drawn again, read again');
    await d.run((win) => invoke(win, 'gitGraphRefreshAfterCommit', 'p1'));
    await d.snap('refreshed after a commit');
    await d.run((win) => invoke(win, 'gitGraphMarkStale', 'p9'));
    await d.run((win) => invoke(win, 'gitGraphRefreshAfterCommit', 'p9'));
    await d.snap('another project ignored');
  },

  contextMenus: async (d) => {
    await d.snap('loaded');
    await d.rightClick(commitRow('c3'));
    await d.snap('commit menu');
    await d.closeMenu();
    await d.rightClick('.gg-pill-local[data-gg-ref-name="main"]');
    await d.snap('local branch menu');
    await d.closeMenu();
    await d.rightClick('.gg-pill-combined');
    await d.snap('remote half of a combined pill');
    await d.closeMenu();
    await d.rightClick('.gg-pill-remote:not(.gg-pill-combined)');
    await d.snap('remote branch menu');
    await d.closeMenu();
    await d.rightClick('.gg-pill-tag');
    await d.snap('tag menu');
    await d.closeMenu();
    await d.rightClick('.gg-stash-badge');
    await d.snap('stash menu');
    await d.closeMenu();
    await d.rightClick('.gg-row[data-gg-kind="uncommitted"]');
    await d.snap('uncommitted menu');
    await d.closeMenu();
    await d.rightClick('#gg-thead');
    await d.snap('column header menu');
    await d.closeMenu();
    await d.click(commitRow('c3'));
    await d.rightClick('.gg-details .gg-link[data-gg-hash]');
    await d.snap('link menu');
    await d.closeMenu();
    await d.rightClick('.gg-file-row');
    await d.snap('file menu');
    await d.menuItem('View Diff');
    await d.snap('view diff');
  },

  selection: async (d) => {
    await d.click('#gg-select-menu-btn');
    await d.snap('selection menu');
    await d.menuItem('Enable Selection');
    await d.snap('selection on');
    await d.click(`${commitRow('d1')} .gg-select-box`);
    await d.snap('one ticked');
    await d.click(`${commitRow('b1')} .gg-select-box`);
    await d.snap('two ticked');
    await d.click('#gg-select-menu-btn');
    await d.snap('menu with a selection');
    await d.menuItem('Invert Selection');
    await d.snap('inverted');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Deselect All');
    await d.snap('deselected');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Select All');
    await d.snap('all ticked');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Cancel Selection');
    await d.snap('selection off');
  },

  compare: async (d) => {
    await d.click(commitRow('e1'));
    await d.dispatch(commitRow('b1'), 'click', { ctrlKey: true }, 'MouseEvent');
    await d.snap('ctrl+click compares');
    await d.key('Escape');
    await d.snap('popup closed');
    await d.click('#gg-select-menu-btn');
    await d.menuItem('Enable Selection');
    await d.click(`${commitRow('d1')} .gg-select-box`);
    await d.click(`${commitRow('b1')} .gg-select-box`);
    await d.click('#gg-compare-btn');
    await d.snap('compare button');
    await d.key('Escape');
    await d.click('#gg-compare-window-btn');
    await d.snap('compare in a window');
  },

  columnHeader: async (d) => {
    await d.rightClick('#gg-thead');
    await d.snap('menu');
    await d.menuItem('Author');
    await d.snap('author hidden');
    await d.rightClick('#gg-thead');
    await d.menuItem('Order: Topological');
    await d.snap('topological order');
    await d.rightClick('#gg-thead');
    await d.menuItem('Date');
    await d.snap('date hidden');
  },

  branchesMenu: async (d) => {
    await d.click('#gg-branches-btn');
    await d.snap('menu open');
    await d.input('#gg-branches-filter', 'feature');
    await d.snap('filtered');
    await d.input('#gg-branches-filter', '');
    await d.click('#gg-branches-sort');
    await d.snap('sorted Z to A');
    await d.click('.gg-branches-list input[data-name="develop"]');
    await d.snap('develop unchecked');
    await d.click('.gg-branches-actions button[data-act="invert"]');
    await d.snap('inverted');
    await d.click('#gg-show-remote');
    await d.snap('remote hidden');
    await d.click('.gg-branches-tab[data-tab="tags"]');
    await d.snap('tags tab');
    await d.click('.gg-branches-actions button[data-act="all"]');
    await d.snap('all tags');
    await d.key('Escape');
    await d.snap('closed by escape');
  },

  settings: async (d) => {
    await d.click('#gg-settings-btn');
    await d.snap('drawer open');
    await d.click('#gg-settings-btn');
    await d.snap('drawer closed');
  },

  fetchProgress: async (d) => {
    await d.snap('loaded');
    let release!: (value: unknown) => void;
    d.setResult(
      'runGitGraphAction',
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await d.click('#gg-fetch-btn');
    await d.snap('running');
    await d.emit('onGitGraphActionProgress', { folderPath: SHOP, actionId: 'fetchAllRemotes', text: 'Receiving objects: 40%' });
    await d.snap('progress text');
    await d.emit('onGitGraphActionProgress', { folderPath: ASSETS, actionId: 'fetchAllRemotes', text: 'not mine' });
    await d.click('.gg-progress-cancel');
    await d.snap('cancelled');
    release({ ok: true });
    await d.view.settle();
    await d.snap('done, read again');
    d.setResult('runGitGraphAction', () => Promise.resolve({ ok: false, error: 'fatal: unable to access <origin>' }));
    await d.click('#gg-fetch-btn');
    await d.snap('failed');
  },

  commitButton: async (d) => {
    await d.snap('loaded');
    await d.click('#gg-commit-btn');
    await d.snap('commit dialog asked for');
    await d.click('#gg-terminal-btn');
    await d.snap('terminal asked for');
  },

  doubleClick: async (d) => {
    await d.dispatch(commitRow('d4'), 'dblclick', {}, 'MouseEvent');
    await d.snap('checkout dialog');
    await d.key('Escape');
    await d.snap('dialog closed');
    await d.dispatch('.gg-pill-local[data-gg-ref-name="feature/wishlist"]', 'dblclick', {}, 'MouseEvent');
    await d.snap('branch checked out');
    await d.dispatch('.gg-pill-combined', 'dblclick', {}, 'MouseEvent');
    await d.snap('combined pill checks out the local branch');
    await d.dispatch('.gg-pill-remote:not(.gg-pill-combined)', 'dblclick', {}, 'MouseEvent');
    await d.snap('lone remote pill does nothing');
  },

  columnResize: async (d) => {
    await d.snap('loaded');
    await d.dispatch('.gg-col-resizer[data-col="author"]', 'pointerdown', { clientX: 0 }, 'MouseEvent');
    await d.run((win) => win.document.dispatchEvent(new win.MouseEvent('pointermove', { clientX: 120, bubbles: true })));
    await d.run((win) => win.document.dispatchEvent(new win.MouseEvent('pointerup', { bubbles: true })));
    await d.snap('author column widened');
  },
};
