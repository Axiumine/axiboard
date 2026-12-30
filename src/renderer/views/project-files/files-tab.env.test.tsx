// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Files tab calls of the rest of the page (filesEnv): each name goes to the module that defines it, with its
// arguments and its answer, and the values are read from their module when asked for, not when the tab is loaded.
import { describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => {
  const echo = (name: string) => vi.fn((...args: unknown[]) => ({ name, args }));
  const helpers = {
    selectedProject: echo('selectedProject'),
    findTreeProject: echo('findTreeProject'),
    launchTargetFor: echo('launchTargetFor'),
    projectSessionsAll: echo('projectSessionsAll'),
    sessionTitle: echo('sessionTitle'),
    cliIcon: echo('cliIcon'),
  };
  const patch =
    <T extends object>(over: Record<string, unknown>) =>
    async (original: () => Promise<T>): Promise<T> =>
      Object.assign({}, await original(), over);
  return {
    echo,
    patch,
    helpers,
    fns: {
      pathBasename: echo('pathBasename'),
      fileKey: echo('fileKey'),
      renderPlanMeta: echo('renderPlanMeta'),
      renderOverview: echo('renderOverview'),
      showProjectTab: echo('showProjectTab'),
      selectProject: echo('selectProject'),
      setProjectGitView: echo('setProjectGitView'),
      sessionEventTime: echo('sessionEventTime'),
      openSession: echo('openSession'),
      launchTerminalSession: echo('launchTerminalSession'),
      resolveDefaultSessionOptions: echo('resolveDefaultSessionOptions'),
      launchNewSession: echo('launchNewSession'),
      openFileInWindow: echo('openFileInWindow'),
      shellEscape: echo('shellEscape'),
      harnessLabel: echo('harnessLabel'),
      harnessIcon: echo('harnessIcon'),
      cliIconClass: echo('cliIconClass'),
      fileIconHtml: echo('fileIconHtml'),
      flushViewerDrafts: echo('flushViewerDrafts'),
      knIsAttached: echo('knIsAttached'),
      knOpenFileSymbols: echo('knOpenFileSymbols'),
      gitGraphState: echo('gitGraphState'),
      gitGraphSaveUiPrefs: echo('gitGraphSaveUiPrefs'),
      gitGraphFocusPending: echo('gitGraphFocusPending'),
      applyFilesViewFileAction: echo('applyFilesViewFileAction'),
      applyBrowserFileAction: echo('applyBrowserFileAction'),
      canManageBrowserEntry: echo('canManageBrowserEntry'),
      openFilesSearch: echo('openFilesSearch'),
      focusFilesSearch: echo('focusFilesSearch'),
      filesSearchHeadHandlers: echo('filesSearchHeadHandlers'),
      renderFilesSearch: echo('renderFilesSearch'),
      createUnifiedMergeViewer: echo('createUnifiedMergeViewer'),
      createReadOnlyViewer: echo('createReadOnlyViewer'),
    },
    ui: { files: new Map<string, unknown>() },
    viewer: { id: 'viewer' },
    // Some modules read an icon as they load.
    picons: new Proxy({}, { get: () => () => '' }),
    icons: { y: () => '' },
    projectWindow: { projectId: 'p1' },
  };
});

vi.mock('../project-page/shell-state', h.patch({ ui: () => h.ui, projectViewerEl: () => h.viewer }));
vi.mock('../../ui/icons', h.patch({ PICONS: h.picons, ICONS: h.icons }));
vi.mock('../project-page/project-window', h.patch({ projectWindow: () => h.projectWindow }));
vi.mock('../projects/helpers-island', h.patch({ projectHelpers: () => h.helpers }));
vi.mock('../projects/helpers', h.patch({ pathBasename: h.fns.pathBasename }));
vi.mock('../project-page/project-files', h.patch({ fileKey: h.fns.fileKey }));
vi.mock('../project-page/overview-page', h.patch({ renderOverview: h.fns.renderOverview, renderPlanMeta: h.fns.renderPlanMeta }));
vi.mock('../project-page/routing', h.patch({ showProjectTab: h.fns.showProjectTab }));
vi.mock('../projects/drawers-render', h.patch({ selectProject: h.fns.selectProject }));
vi.mock('../git-workspace/workspace', h.patch({ setProjectGitView: h.fns.setProjectGitView }));
vi.mock('../../app/shell/activity', h.patch({ sessionEventTime: h.fns.sessionEventTime }));
vi.mock('../../app/shell/open-session', h.patch({ openSession: h.fns.openSession, launchNewSession: h.fns.launchNewSession }));
vi.mock('../dialogs/session-launch', h.patch({ launchTerminalSession: h.fns.launchTerminalSession, resolveDefaultSessionOptions: h.fns.resolveDefaultSessionOptions }));
vi.mock('../files/files-view', h.patch({ openFileInWindow: h.fns.openFileInWindow, applyFilesViewFileAction: h.fns.applyFilesViewFileAction }));
vi.mock('../files/file-panel', h.patch({ applyBrowserFileAction: h.fns.applyBrowserFileAction, canManageBrowserEntry: h.fns.canManageBrowserEntry }));
vi.mock('../../ui/utils', h.patch({ shellEscape: h.fns.shellEscape, harnessLabel: h.fns.harnessLabel, harnessIcon: h.fns.harnessIcon, cliIconClass: h.fns.cliIconClass, menuClis: () => ['claude', 'codex'] }));
vi.mock('../../ui/file-icons', h.patch({ fileIconHtml: h.fns.fileIconHtml }));
vi.mock('../viewer/viewer-panel', h.patch({ flushViewerDrafts: h.fns.flushViewerDrafts }));
vi.mock('../knowledge/links', h.patch({ knIsAttached: h.fns.knIsAttached, knOpenFileSymbols: h.fns.knOpenFileSymbols }));
vi.mock('../git-graph/state', h.patch({ gitGraphState: h.fns.gitGraphState, gitGraphSaveUiPrefs: h.fns.gitGraphSaveUiPrefs }));
vi.mock('../git-graph/data', h.patch({ gitGraphFocusPending: h.fns.gitGraphFocusPending }));
vi.mock(
  './search',
  h.patch({
    openFilesSearch: h.fns.openFilesSearch,
    focusFilesSearch: h.fns.focusFilesSearch,
    filesSearchHeadHandlers: h.fns.filesSearchHeadHandlers,
    renderFilesSearch: h.fns.renderFilesSearch,
  }),
);
vi.mock('../../editor/factories', () => ({
  editor: { createUnifiedMergeViewer: h.fns.createUnifiedMergeViewer, createReadOnlyViewer: h.fns.createReadOnlyViewer },
}));

import { app } from '../../app/shell/state';
import { EditorTabs } from '../viewer/editor-tabs';
import { ViewerPanel } from '../viewer/viewer-panel';
import { getFilesClipboard, setFilesClipboard } from './files-tab';
import { filesEnv } from './files-tab-env';
import type { FilesProject } from '../files-common/paths';
import { partly } from '../../../../testing/stand-in';
import type { GgState } from '../git-graph/types';
import type { FileActionChange } from '../viewer/file-actions';

const project: FilesProject = { id: 'p1', name: 'Alpha', root: '/demo/alpha' };
const sent = (name: string, ...args: unknown[]) => ({ name, args });

describe('filesEnv: the values', () => {
  test('are read from the module that has them, when asked for', () => {
    expect(filesEnv.projectsUi).toBe(h.ui);
    expect(filesEnv.projectViewer).toBe(h.viewer);
    expect(filesEnv.PICONS).toBe(h.picons);
    expect(filesEnv.ICONS).toBe(h.icons);
    expect(filesEnv.projectWindow()).toBe(h.projectWindow);
    expect(filesEnv.sessionWindow()).toBeNull();
    expect(filesEnv.LAUNCH_CLIS).toEqual(['claude', 'codex']);
    expect(filesEnv.EditorTabs).toBe(EditorTabs);
    expect(filesEnv.ViewerPanel).toBe(ViewerPanel);
  });

  test('of the app shell follow its state', () => {
    const tree = { projects: [{ id: 'p1' }] };
    const pty = new Set(['s1']);
    Object.assign(app, { cachedProjectTreeAll: tree, activePtyIds: pty, activeTab: 'projects' });
    expect(filesEnv.cachedProjectTreeAll).toBe(tree);
    expect(filesEnv.activePtyIds).toBe(pty);
    expect(filesEnv.activeTab).toBe('projects');
  });
});

describe('filesEnv: the project helpers', () => {
  test('are looked up each time and forward their arguments', () => {
    expect(filesEnv.selectedProject()).toEqual(sent('selectedProject'));
    expect(filesEnv.findTreeProject('p1')).toEqual(sent('findTreeProject', 'p1'));
    expect(filesEnv.launchTargetFor(project)).toEqual(sent('launchTargetFor', project));
    expect(filesEnv.projectSessionsAll(project)).toEqual(sent('projectSessionsAll', project));
    const session = { sessionId: 's1' };
    expect(filesEnv.sessionTitle(session)).toEqual(sent('sessionTitle', session));
    expect(filesEnv.cliIcon(session, 14)).toEqual(sent('cliIcon', session, 14));
  });
});

describe('filesEnv: the calls', () => {
  test('into the page and the shell forward their arguments and give back the answer', () => {
    const session = { sessionId: 's1' };
    const target = { projectPath: '/demo/alpha' };
    expect(filesEnv.pathBasename('/a/b')).toEqual(sent('pathBasename', '/a/b'));
    expect(filesEnv.fileKey(project, 'CLAUDE.md')).toEqual(sent('fileKey', project, 'CLAUDE.md'));
    filesEnv.renderPlanMeta(project);
    expect(h.fns.renderPlanMeta).toHaveBeenCalledWith(project);
    filesEnv.renderOverview();
    expect(h.fns.renderOverview).toHaveBeenCalledWith();
    filesEnv.showProjectTab(project, 'files');
    expect(h.fns.showProjectTab).toHaveBeenCalledWith(project, 'files');
    filesEnv.selectProject('p1', { tab: 'files' });
    expect(h.fns.selectProject).toHaveBeenCalledWith('p1', { tab: 'files' });
    filesEnv.setProjectGitView(project, 'graph');
    expect(h.fns.setProjectGitView).toHaveBeenCalledWith(project, 'graph');
    expect(filesEnv.sessionEventTime(session)).toEqual(sent('sessionEventTime', session));
    expect(filesEnv.openSession(session)).toEqual(sent('openSession', session));
    filesEnv.launchTerminalSession(target);
    expect(h.fns.launchTerminalSession).toHaveBeenCalledWith(target);
    expect(filesEnv.resolveDefaultSessionOptions(target)).toEqual(sent('resolveDefaultSessionOptions', target));
    expect(filesEnv.launchNewSession(target, { model: 'm' })).toEqual(sent('launchNewSession', target, { model: 'm' }));
    filesEnv.openFileInWindow('/demo/alpha/a.md');
    expect(h.fns.openFileInWindow).toHaveBeenCalledWith('/demo/alpha/a.md');
    expect(filesEnv.flushViewerDrafts()).toEqual(sent('flushViewerDrafts'));
  });

  test('into the icons and the CLIs forward their arguments', () => {
    expect(filesEnv.shellEscape('/a b')).toEqual(sent('shellEscape', '/a b'));
    expect(filesEnv.harnessLabel('claude')).toEqual(sent('harnessLabel', 'claude'));
    expect(filesEnv.harnessIcon('claude', 12, 'x')).toEqual(sent('harnessIcon', 'claude', 12, 'x'));
    expect(filesEnv.cliIconClass('codex')).toEqual(sent('cliIconClass', 'codex'));
    expect(filesEnv.fileIconHtml('a.ts', { dir: false })).toEqual(sent('fileIconHtml', 'a.ts', { dir: false }));
  });

  test('into the knowledge and git graph forward their arguments', () => {
    const state = partly<GgState>({ selectedRepo: 'r' });
    const body = document.createElement('div');
    expect(filesEnv.knIsAttached(project, '/demo/alpha')).toEqual(sent('knIsAttached', project, '/demo/alpha'));
    filesEnv.knOpenFileSymbols(project, '/demo/alpha', 'a.ts');
    expect(h.fns.knOpenFileSymbols).toHaveBeenCalledWith(project, '/demo/alpha', 'a.ts');
    expect(filesEnv.gitGraphState('p1')).toEqual(sent('gitGraphState', 'p1'));
    filesEnv.gitGraphSaveUiPrefs('p1', state);
    expect(h.fns.gitGraphSaveUiPrefs).toHaveBeenCalledWith('p1', state);
    filesEnv.gitGraphFocusPending(project, state, body);
    expect(h.fns.gitGraphFocusPending).toHaveBeenCalledWith(project, state, body);
  });

  test('into the editor forward their arguments', () => {
    const host = document.createElement('div');
    expect(filesEnv.createUnifiedMergeViewer(host, 'a', 'b', { filename: 'f.ts', x: 1 })).toEqual(sent('createUnifiedMergeViewer', host, 'a', 'b', { filename: 'f.ts', x: 1 }));
    expect(filesEnv.createReadOnlyViewer(host, 'text', 'f.ts')).toEqual(sent('createReadOnlyViewer', host, 'text', 'f.ts'));
  });

  test('into the file actions and the search forward their arguments', () => {
    const change: FileActionChange = { filePath: '/demo/alpha/a.md' };
    const body = document.createElement('div');
    expect(filesEnv.applyFilesViewFileAction(change)).toEqual(sent('applyFilesViewFileAction', change));
    expect(filesEnv.applyBrowserFileAction(change)).toEqual(sent('applyBrowserFileAction', change));
    expect(filesEnv.canManageBrowserEntry('/demo/alpha', 'a.md')).toEqual(sent('canManageBrowserEntry', '/demo/alpha', 'a.md'));
    filesEnv.openFilesSearch(project, { root: '/demo/alpha', include: 'src' });
    expect(h.fns.openFilesSearch).toHaveBeenCalledWith(project, { root: '/demo/alpha', include: 'src' });
    filesEnv.focusFilesSearch(body);
    expect(h.fns.focusFilesSearch).toHaveBeenCalledWith(body);
    expect(filesEnv.filesSearchHeadHandlers(project, '/demo/alpha', body)).toEqual(sent('filesSearchHeadHandlers', project, '/demo/alpha', body));
    filesEnv.renderFilesSearch(project, '/demo/alpha', body);
    expect(h.fns.renderFilesSearch).toHaveBeenCalledWith(project, '/demo/alpha', body);
  });
});

describe('the clipboard of the Files tab', () => {
  test('is read and set through its accessors', () => {
    expect(getFilesClipboard()).toBeNull();
    const clip = { mode: 'copy', root: '/demo/alpha', rel: 'a.md', name: 'a.md', isDir: false } as const;
    setFilesClipboard(clip);
    expect(getFilesClipboard()).toBe(clip);
    setFilesClipboard(null);
    expect(getFilesClipboard()).toBeNull();
  });
});
