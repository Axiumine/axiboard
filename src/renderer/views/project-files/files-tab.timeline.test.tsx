// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files tab's Timeline (the commits that changed a file or a folder), its menu, the link into the Git graph, and the
// divider between the tree and the editor.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

interface MenuRow {
  label?: string;
  head?: string;
  disabled?: boolean;
  hint?: string;
  onClick?: () => unknown;
}
const h = vi.hoisted((): { alerts: unknown[]; menus: Array<{ items: MenuRow[]; at: unknown }> } => ({ alerts: [], menus: [] }));

vi.mock('../../ui/overlay-target', async (original) => ({
  ...(await original<typeof import('../../ui/overlay-target')>()),
  alertOnTarget: (message: unknown) => {
    h.alerts.push(message);
  },
}));
vi.mock('../../ui/context-menu', async (original) => ({
  ...(await original<typeof import('../../ui/context-menu')>()),
  showContextMenu: (items: MenuRow[], at: unknown) => {
    h.menus.push({ items, at });
  },
}));

import { must, pick, setHtml } from '../../../../testing/dom-query';
import { APP, ROOT, installApi, loadTab } from '../../../../testing/files-tab-coverage-world';
import type { TabWorld } from '../../../../testing/files-tab-coverage-world';
import { app } from '../../app/shell/state';
import { partly } from '../../../../testing/stand-in';
import type { TimelineAnswer } from '../../../common/ipc/types';

/** The commit as main sends one for a file it has no path of: the key is missing, not undefined. */
const withoutPath = (commit: typeof COMMIT): Omit<typeof COMMIT, 'path'> => {
  const copy: Omit<typeof COMMIT, 'path'> & { path?: string } = { ...commit };
  delete copy.path;
  return copy;
};
const flush = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
const FILE = { name: 'a.md', relativePath: 'docs/a.md', type: 'file', viewable: true };
const DIR = { name: 'docs', relativePath: 'docs', type: 'directory' };
const COMMIT = { hash: 'abc1234def', shortHash: 'abc1234', subject: 'Fix the cart', authorName: 'Ada', authorEmail: 'ada@example.test', date: Date.UTC(2026, 0, 1), path: 'docs/a.md', oldPath: 'docs/old.md' };
const HISTORY = { ok: true, repoRoot: ROOT, uncommitted: true, entries: [COMMIT] };

let world: TabWorld;
beforeEach(async () => {
  h.alerts = [];
  h.menus = [];
  Object.assign(app, { cachedProjectTreeAll: null });
  world = await loadTab();
  setHtml(world.viewer, `<div id="ws-timeline" data-root="${ROOT}" hidden></div><div id="ws-editor"></div><div id="git-workspace-view"></div>`);
});
afterEach(() => {
  vi.useRealTimers();
});

const stateOf = () => world.tab.filesState(world.project, ROOT);
const paneOf = (): HTMLElement => pick(world.viewer, '#ws-timeline');
const rowsOf = (): HTMLElement[] => [...paneOf().querySelectorAll<HTMLElement>('.ws-timeline-row')];
const lastMenu = () => must(h.menus.at(-1));

describe('openTimeline', () => {
  test('asks main for the history of the entry and draws it; another folder than the one shown is switched to', async () => {
    const api = installApi({ getFileTimeline: HISTORY });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(api.getFileTimeline).toHaveBeenCalledWith(ROOT, 'docs/a.md');
    expect(stateOf().timeline).toMatchObject({ rel: 'docs/a.md', name: 'a.md', isDir: false, loading: false });
    expect(world.log.filter((entry) => entry[0] === 'renderOverview')).toEqual([]);
    await world.tab.openTimeline(world.project, APP, DIR);
    expect(world.tab.filesUi(world.project).root).toBe(APP);
    expect(world.log).toContainEqual(['renderOverview']);
    expect(world.tab.filesState(world.project, APP).timeline?.isDir).toBe(true);
  });
});

describe('loadTimeline', () => {
  test('without a Timeline there is nothing to load', async () => {
    const api = installApi({ getFileTimeline: HISTORY });
    await world.tab.loadTimeline(world.project, stateOf());
    expect(api.getFileTimeline).not.toHaveBeenCalled();
  });

  test('says it is reading, then lists the uncommitted changes and each commit with who and when', async () => {
    const gate: { finish(value: unknown): void } = { finish: () => undefined };
    installApi({
      getFileTimeline: () =>
        new Promise((resolve) => {
          gate.finish = resolve;
        }),
    });
    const state = stateOf();
    state.timeline = { rel: 'docs/a.md', name: 'a.md', isDir: false, data: null, error: null, request: 0 };
    const pending = world.tab.loadTimeline(world.project, state);
    expect(paneOf().textContent).toContain('Reading the history…');
    expect(paneOf().hidden).toBe(false);
    gate.finish(HISTORY);
    await pending;
    expect(rowsOf().map((row) => row.querySelector('.ws-timeline-subject')?.textContent)).toEqual(['Uncommitted changes', 'Fix the cart']);
    expect(rowsOf().map((row) => row.querySelector('.ws-timeline-meta')?.textContent)).toEqual(['Working tree', expect.stringMatching(/^Ada · /)]);
    expect(must(rowsOf().at(0)).className).toContain('is-working');
    expect(must(rowsOf().at(0)).title).toBe('Changes not committed yet');
    expect(must(rowsOf().at(1)).title).toContain('abc1234 · Ada <ada@example.test>');
  });

  test('an error, a folder that is no repository, and a repository with no commit each say so', async () => {
    const api = installApi({ getFileTimeline: { ok: false, error: 'git is not installed' } });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(paneOf().textContent).toContain('git is not installed');
    api.getFileTimeline.mockResolvedValue({ ok: false });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(paneOf().textContent).toContain('Could not read the history.');
    api.getFileTimeline.mockImplementation(() => {
      throw new Error('Offline');
    });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(paneOf().textContent).toContain('Offline');
    api.getFileTimeline.mockResolvedValue({ ok: true, repoRoot: null });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(paneOf().textContent).toContain('Not in a Git repository');
    api.getFileTimeline.mockResolvedValue({ ok: true, repoRoot: ROOT, entries: [] });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(paneOf().textContent).toContain('No commits yet.');
    api.getFileTimeline.mockResolvedValue({ ok: true, repoRoot: ROOT, uncommitted: true });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    expect(rowsOf()).toHaveLength(1);
  });

  test('an answer that arrives after the Timeline was closed or asked again is dropped', async () => {
    const gates: Array<(value: unknown) => void> = [];
    installApi({
      getFileTimeline: () =>
        new Promise((resolve) => {
          gates.push(resolve);
        }),
    });
    const state = stateOf();
    state.timeline = { rel: 'docs/a.md', name: 'a.md', isDir: false, data: null, error: null, request: 0 };
    const first = world.tab.loadTimeline(world.project, state);
    const second = world.tab.loadTimeline(world.project, state);
    must(gates[0])(HISTORY);
    await first;
    expect(must(state.timeline).data).toBeNull();
    state.timeline = null;
    must(gates[1])(HISTORY);
    await second;
    expect(paneOf().textContent).toContain('Reading the history…');
    expect(state.timeline).toBeNull();
  });
});

describe('renderTimeline', () => {
  test('a page with no pane, or the pane of another folder, draws nothing; no Timeline hides and empties the pane', () => {
    const state = stateOf();
    state.timeline = { rel: 'a', name: 'a', isDir: false, data: null, error: 'x', request: 0 };
    world.viewer.innerHTML = '';
    expect(() => world.tab.renderTimeline(world.project, state)).not.toThrow();
    setHtml(world.viewer, '<div id="ws-timeline" data-root="/other"></div>');
    world.tab.renderTimeline(world.project, state);
    expect(paneOf().childElementCount).toBe(0);
    setHtml(world.viewer, `<div id="ws-timeline" data-root="${ROOT}"><i></i></div>`);
    state.timeline = null;
    world.tab.renderTimeline(world.project, state);
    expect(paneOf().hidden).toBe(true);
    expect(paneOf().childElementCount).toBe(0);
  });

  test('Refresh reads again; Close empties the pane', async () => {
    const api = installApi({ getFileTimeline: HISTORY });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    fireEvent.click(pick(paneOf(), '[data-act="refresh"]'));
    await flush();
    expect(api.getFileTimeline).toHaveBeenCalledTimes(2);
    fireEvent.click(pick(paneOf(), '[data-act="close"]'));
    expect(stateOf().timeline).toBeNull();
    expect(paneOf().hidden).toBe(true);
  });

  test('a click on a commit of a file opens its change; on one of a folder it shows the commit in the Git graph', async () => {
    const api = installApi({ getFileTimeline: HISTORY, getFileTimelineDiff: { ok: true, oldContent: 'a', newContent: 'b' } });
    world.globals.gitGraphState = () => ({});
    await world.tab.openTimeline(world.project, ROOT, FILE);
    fireEvent.click(must(rowsOf().at(1)));
    await flush();
    expect(world.log).toContainEqual(['createUnifiedMergeViewer', 'a.md', 'a', 'b', { readOnly: true }]);
    api.getFileTimeline.mockResolvedValue({ ...HISTORY, repoRoot: APP });
    await world.tab.openTimeline(world.project, ROOT, DIR);
    world.globals.gitGraphState = () => ({});
    fireEvent.click(must(rowsOf().at(0)));
    fireEvent.click(must(rowsOf().at(1)));
    expect(world.log).toContainEqual(['setProjectGitView', world.project, 'history']);
  });

  test('the context menu of a commit is its menu, at the pointer', async () => {
    installApi({ getFileTimeline: HISTORY });
    await world.tab.openTimeline(world.project, ROOT, FILE);
    fireEvent.contextMenu(must(rowsOf().at(1)), { clientX: 7, clientY: 8 });
    expect(lastMenu().at).toEqual({ x: 7, y: 8 });
    expect(lastMenu().items[0]).toMatchObject({ head: 'abc1234' });
  });
});

describe('opening a change or a version', () => {
  const timelineOf = (isDir = false) => {
    const state = stateOf();
    state.timeline = { rel: 'docs/a.md', name: 'a.md', isDir, data: null, error: null, request: 0 };
    return state;
  };

  test('a change is shown as a diff of the file; the title says which commit, or that it is not committed', async () => {
    const api = installApi({ getFileTimelineDiff: { ok: true, oldContent: 'old', newContent: 'new' } });
    const state = timelineOf();
    await world.tab.openTimelineChange(world.project, state, COMMIT);
    expect(api.getFileTimelineDiff).toHaveBeenCalledWith(ROOT, 'docs/a.md', 'abc1234def', 'docs/a.md', 'docs/old.md');
    expect(must(world.viewer.querySelector('.ws-diff-detail')).textContent).toBe('abc1234 · Fix the cart');
    await world.tab.openTimelineChange(world.project, state, { hash: null, subject: 'Uncommitted changes' });
    expect(api.getFileTimelineDiff).toHaveBeenLastCalledWith(ROOT, 'docs/a.md', null, undefined, undefined);
    expect(must(world.viewer.querySelector('.ws-diff-detail')).textContent).toBe('Uncommitted changes');
  });

  test('a change that cannot be read is said, with a reason or without', async () => {
    const api = installApi({ getFileTimelineDiff: { ok: false, error: 'bad object' } });
    await world.tab.openTimelineChange(world.project, timelineOf(), COMMIT);
    api.getFileTimelineDiff.mockResolvedValue({ ok: false });
    await world.tab.openTimelineChange(world.project, timelineOf(), COMMIT);
    api.getFileTimelineDiff.mockImplementation(() => {
      throw new Error('Offline');
    });
    await world.tab.openTimelineChange(world.project, timelineOf(), COMMIT);
    expect(h.alerts).toEqual(['bad object', 'Could not read this change.', 'Offline']);
  });

  test('a version is the file itself, read only, in place of the diff', async () => {
    const api = installApi({ getFileAtCommit: { ok: true, content: 'at that commit' } });
    await world.tab.openTimelineVersion(world.project, timelineOf(), COMMIT);
    expect(api.getFileAtCommit).toHaveBeenCalledWith(ROOT, 'docs/a.md', 'abc1234def', 'docs/a.md');
    expect(world.log).toContainEqual(['createReadOnlyViewer', 'a.md', 'at that commit']);
    expect(must(world.viewer.querySelector('.ws-diff-title')).textContent).toBe('a.md at abc1234');
    expect(world.viewer.querySelector('.viewer-stub[data-kind="file"]')).not.toBeNull();
  });

  test("a diff area that is not this tab's own gets the viewer without it being kept", async () => {
    installApi({ getFileAtCommit: { ok: true, content: 'text' } });
    setHtml(world.viewer, '<div class="ws-diff-view"><div class="ws-diff-body"></div></div>');
    await world.tab.openTimelineVersion(world.project, timelineOf(), COMMIT);
    expect(world.log).toContainEqual(['createReadOnlyViewer', 'a.md', 'text']);
  });

  test('a version that cannot be read is said; with a path of its own it is asked for by it', async () => {
    const api = installApi({ getFileAtCommit: { ok: false, error: 'bad object' } });
    await world.tab.openTimelineVersion(world.project, timelineOf(), withoutPath(COMMIT));
    expect(api.getFileAtCommit).toHaveBeenCalledWith(ROOT, 'docs/a.md', 'abc1234def', undefined);
    api.getFileAtCommit.mockResolvedValue({ ok: false });
    await world.tab.openTimelineVersion(world.project, timelineOf(), COMMIT);
    api.getFileAtCommit.mockImplementation(() => {
      throw new Error('Offline');
    });
    await world.tab.openTimelineVersion(world.project, timelineOf(), COMMIT);
    expect(h.alerts).toEqual(['bad object', 'Could not read this version.', 'Offline']);
  });
});

describe('the Git graph', () => {
  const folderProject = (): void => {
    Object.assign(world.project, { folders: [null, { path: `${APP}/`, mode: 'in-place', realPath: '/real/app' }, { path: '/code/other', mode: 'in-place' }] });
  };

  test('the attached folder that is the repository, by its path or its real path, or none', () => {
    folderProject();
    expect(world.tab.gitGraphFolderFor(world.project, APP)?.path).toBe(`${APP}/`);
    expect(world.tab.gitGraphFolderFor(world.project, '/real/app/')?.path).toBe(`${APP}/`);
    expect(world.tab.gitGraphFolderFor(world.project, '/elsewhere')).toBeNull();
    expect(world.tab.gitGraphFolderFor({ id: 'p1', root: ROOT }, APP)).toBeNull();
  });

  test('a commit of a repository that is not attached is not shown', () => {
    folderProject();
    world.tab.showCommitInGitGraph(world.project, '/elsewhere', 'abc');
    expect(world.log).toEqual([]);
  });

  test('the History view shows the repository and picks the commit; a repository already shown is not reset', () => {
    folderProject();
    const state: Record<string, unknown> = { selectedRepos: [], selectedRepo: null, selectedHash: 'old', detailsData: {}, repositories: { stale: true } };
    world.globals.gitGraphState = () => state;
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    expect(state).toMatchObject({ selectedRepos: [`${APP}/`], selectedRepo: `${APP}/`, selectedHash: null, detailsData: null, repositories: null, pendingFocusHash: 'abc', pendingFocusRepo: `${APP}/`, focusTries: 0 });
    expect(world.log).toContainEqual(['gitGraphSaveUiPrefs', 'p1', state]);
    expect(world.log).toContainEqual(['showProjectTab', world.project, 'git']);
    world.log.length = 0;
    world.tab.showCommitInGitGraph(world.project, APP, 'def');
    expect(world.log.filter((entry) => entry[0] === 'gitGraphSaveUiPrefs')).toEqual([]);
    expect(state.pendingFocusHash).toBe('def');
  });

  test('several repositories shown, this one among them, are kept; a list that is no list is empty', () => {
    folderProject();
    const state: Record<string, unknown> = { selectedRepos: [`${APP}/`, '/code/other'], selectedRepo: '/code/other', selectedHash: 'keep' };
    world.globals.gitGraphState = () => state;
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    expect(state.selectedRepos).toEqual([`${APP}/`, '/code/other']);
    expect(state.selectedHash).toBe('keep');
    const odd: Record<string, unknown> = { selectedRepos: 'none' };
    world.globals.gitGraphState = () => odd;
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    expect(odd.selectedRepos).toEqual([`${APP}/`]);
  });

  test('a History already loaded has the commit picked at once; one still loading, or with no rows, waits', () => {
    folderProject();
    const state: Record<string, unknown> = { selectedRepos: [`${APP}/`], selectedRepo: `${APP}/`, repositories: [{}], rows: [{}] };
    world.globals.gitGraphState = () => state;
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    expect(world.log.filter((entry) => entry[0] === 'gitGraphFocusPending')).toHaveLength(1);
    state.rows = undefined;
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    state.rows = [{}];
    state.repositories = null;
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    world.viewer.innerHTML = '';
    state.repositories = [{}];
    world.tab.showCommitInGitGraph(world.project, APP, 'abc');
    expect(world.log.filter((entry) => entry[0] === 'gitGraphFocusPending')).toHaveLength(1);
  });
});

describe('the menu of a commit', () => {
  const timeline = (isDir: boolean, data: TimelineAnswer | null) => {
    const state = stateOf();
    state.timeline = { rel: 'docs/a.md', name: 'a.md', isDir, data, error: null, request: 0 };
    return state;
  };
  const labels = (rows: MenuRow[]) => rows.map((row) => row.label ?? row.head);

  test('a commit of a file: open the change, the version, show it in the graph, copy the id and the message', () => {
    world.project.folders = [{ path: ROOT, mode: 'in-place' }];
    installApi({ writeClipboard: undefined });
    const rows = world.tab.timelineMenuItems(world.project, timeline(false, HISTORY), COMMIT);
    expect(labels(rows)).toEqual(['abc1234', 'Open Changes', 'Open File at This Version', 'Show in Git Graph', undefined, 'Copy Commit ID', 'Copy Commit Message']);
    expect(must(rows.find((row) => row.label === 'Show in Git Graph'))).toMatchObject({ disabled: false, hint: '' });
  });

  test('a repository that is not attached cannot be shown in the graph; a folder has no change to open', () => {
    const rows = world.tab.timelineMenuItems(world.project, timeline(false, null), COMMIT);
    expect(must(rows.find((row) => row.label === 'Show in Git Graph'))).toMatchObject({ disabled: true, hint: 'attach the repository' });
    const folderRows = world.tab.timelineMenuItems(world.project, timeline(true, HISTORY), COMMIT);
    expect(labels(folderRows)).toEqual(['abc1234', 'Show in Git Graph', undefined, 'Copy Commit ID', 'Copy Commit Message']);
  });

  test('the working tree can only be compared, and each row acts', async () => {
    const api = installApi({ writeClipboard: undefined, getFileTimelineDiff: { ok: true, oldContent: 'a', newContent: 'b' }, getFileAtCommit: { ok: true, content: 'v' } });
    world.project.folders = [{ path: ROOT, mode: 'in-place' }];
    const state = timeline(false, HISTORY);
    expect(labels(world.tab.timelineMenuItems(world.project, state, { hash: null, subject: 'Uncommitted changes' }))).toEqual(['Working tree', 'Open Changes']);
    const rows = world.tab.timelineMenuItems(world.project, state, COMMIT);
    await must(rows.find((row) => row.label === 'Open Changes')).onClick?.();
    await must(rows.find((row) => row.label === 'Open File at This Version')).onClick?.();
    world.globals.gitGraphState = () => ({});
    must(rows.find((row) => row.label === 'Show in Git Graph')).onClick?.();
    must(rows.find((row) => row.label === 'Copy Commit ID')).onClick?.();
    must(rows.find((row) => row.label === 'Copy Commit Message')).onClick?.();
    expect(api.writeClipboard).toHaveBeenCalledWith('abc1234def');
    expect(api.writeClipboard).toHaveBeenLastCalledWith('Fix the cart');
    expect(api.getFileTimelineDiff).toHaveBeenCalled();
    expect(api.getFileAtCommit).toHaveBeenCalled();
  });
});

describe('bindFilesDivider', () => {
  const build = () => {
    const container = document.createElement('div');
    setHtml(container, '<div class="side"></div><div class="ws-files-divider" tabindex="0"></div>');
    document.body.appendChild(container);
    const handle = pick(container, '.ws-files-divider');
    handle.setPointerCapture = vi.fn();
    container.getBoundingClientRect = () => partly<DOMRect>({ width: 1000 });
    must(container.firstElementChild).getBoundingClientRect = () => partly<DOMRect>({ width: 300 });
    return { container, handle };
  };
  const pointer = (type: string, init: Record<string, unknown>): Event => Object.assign(new Event(type, { cancelable: true }), { button: 0, clientX: 0, pointerId: 1, ...init });

  test('starts from the width it kept, within what the panel allows', () => {
    localStorage.setItem('project-files-tree-width:p1', '250');
    const { container, handle } = build();
    world.tab.bindFilesDivider(world.project, container);
    expect(container.style.getPropertyValue('--files-tree-width')).toBe('250px');
    expect(handle.getAttribute('aria-valuenow')).toBe('250');
    localStorage.setItem('project-files-tree-width:p1', '5000');
    world.tab.bindFilesDivider(world.project, container);
    expect(container.style.getPropertyValue('--files-tree-width')).toBe('600px');
    localStorage.setItem('project-files-tree-width:p1', 'nope');
    const fresh = build();
    world.tab.bindFilesDivider(world.project, fresh.container);
    expect(fresh.container.style.getPropertyValue('--files-tree-width')).toBe('');
  });

  test('a drag follows the pointer and keeps the width at its end; another button does not drag', () => {
    const { container, handle } = build();
    world.tab.bindFilesDivider(world.project, container);
    handle.dispatchEvent(pointer('pointerdown', { button: 2 }));
    handle.dispatchEvent(pointer('pointermove', { clientX: 50 }));
    expect(container.style.getPropertyValue('--files-tree-width')).toBe('');
    handle.dispatchEvent(pointer('lostpointercapture', {}));
    expect(localStorage.getItem('project-files-tree-width:p1')).toBeNull();
    const down = pointer('pointerdown', { clientX: 100 });
    handle.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(container.classList.contains('is-resizing')).toBe(true);
    handle.dispatchEvent(pointer('pointermove', { clientX: 140 }));
    expect(container.style.getPropertyValue('--files-tree-width')).toBe('340px');
    handle.dispatchEvent(pointer('lostpointercapture', {}));
    expect(container.classList.contains('is-resizing')).toBe(false);
    expect(localStorage.getItem('project-files-tree-width:p1')).toBe('340');
  });

  test('letting go with no move keeps the width the panel has', () => {
    const { container, handle } = build();
    world.tab.bindFilesDivider(world.project, container);
    handle.dispatchEvent(pointer('pointerdown', {}));
    handle.dispatchEvent(pointer('lostpointercapture', {}));
    expect(localStorage.getItem('project-files-tree-width:p1')).toBe('300');
  });

  test('the arrow keys move it by twenty and keep it; other keys do nothing', () => {
    const { container, handle } = build();
    world.tab.bindFilesDivider(world.project, container);
    fireEvent.keyDown(handle, { key: 'Tab' });
    expect(localStorage.getItem('project-files-tree-width:p1')).toBeNull();
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(localStorage.getItem('project-files-tree-width:p1')).toBe('320');
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(localStorage.getItem('project-files-tree-width:p1')).toBe('280');
  });
});
