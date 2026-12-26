// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// page-deps.ts: every call the Worktrees tab makes outside its folder reaches the module that defines it, with its
// arguments, and brings the answer back (the modules are stand-ins that record the call).
// Run: npx vitest run src/renderer/views/worktrees/page-deps.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';
import type { GgState } from '../git-graph/types';
import type { LaunchTarget } from '../projects/types';
import type { LiveSession } from './worktrees-list';

const m = vi.hoisted(() => {
  const fns: Record<string, ReturnType<typeof vi.fn>> = {};
  const fn = (name: string, answer?: unknown) => (fns[name] = vi.fn(() => answer));
  return { fns, fn };
});

vi.mock('../../app/shell/open-session', () => ({ launchNewSession: m.fn('launchNewSession', 'launched') }));
vi.mock('../../ui/context-menu', () => ({ showContextMenu: m.fn('showContextMenu', 'menu') }));
vi.mock('../../ui/icons', () => ({ ICONS: { terminal: m.fn('terminal', '<t/>'), folderOpen: m.fn('folderOpen', '<f/>') } }));
vi.mock('../../ui/file-icons', () => ({ fileIconHtml: m.fn('fileIconHtml', '<i/>') }));
vi.mock('../sidebar/reveal', () => ({
  withReveal: vi.fn((name: string, opener: (target: unknown) => unknown) => (target: unknown) => `${name}:${String(opener(target))}`),
}));
vi.mock('../dialogs/session-launch', () => ({
  launchTerminalSession: m.fn('launchTerminalSession', 'terminal-session'),
  resolveDefaultSessionOptions: m.fn('resolveDefaultSessionOptions', Promise.resolve({ model: 'x' })),
}));
vi.mock('../dialogs/dialogs', () => ({ showNewSessionDialog: m.fn('showNewSessionDialog', 'dialog') }));
vi.mock('../projects/helpers-island', () => {
  const helpers = {
    launchTargetFor: m.fn('launchTargetFor', { id: 'target' }),
    setProjectTab: m.fn('setProjectTab', 'tab-set'),
    selectedProject: m.fn('selectedProject', { id: 'p1' }),
    projectTab: m.fn('projectTab', 'git'),
    sessionTitle: m.fn('sessionTitle', 'Title'),
    sessionActivity: m.fn('sessionActivity', 'working'),
    cliIcon: m.fn('cliIcon', '<cli/>'),
  };
  return { projectHelpers: () => helpers };
});
vi.mock('../projects/menus-items', () => ({ attachFolderAsk: m.fn('attachFolderAsk', 'asked') }));
vi.mock('../project-page/overview-page', () => ({ renderOverview: m.fn('renderOverview', 'overview') }));
vi.mock('../project-page/routing', () => ({ showProjectTab: m.fn('showProjectTab', 'shown') }));
vi.mock('../git-workspace/workspace', () => ({
  gitDiffLines: m.fn('gitDiffLines', '<lines/>'),
  gitTabState: m.fn('gitTabState', { selectedRepo: '/r' }),
  projectGitView: m.fn('projectGitView', 'changes'),
  setProjectGitView: m.fn('setProjectGitView', 'view-set'),
}));
vi.mock('../git-graph/state', () => ({ gitGraphSaveUiPrefs: m.fn('gitGraphSaveUiPrefs', 'saved'), gitGraphState: m.fn('gitGraphState', { open: true }) }));
vi.mock('../knowledge/links', () => ({ knOpenImpact: m.fn('knOpenImpact', 'impact') }));

import { pageDeps, pageHas } from './page-deps';

const project = { id: 'p1' };
const target = partly<LaunchTarget>({ projectPath: '/t' });
const session = partly<LiveSession>({ sessionId: 's' });

describe('pageDeps', () => {
  test('the session launchers and dialogs take their arguments and answer', async () => {
    expect(pageDeps.launchNewSession(target, { fresh: true })).toBe('launched');
    expect(m.fns.launchNewSession).toHaveBeenCalledWith(target, { fresh: true });
    expect(pageDeps.showContextMenu([{ label: 'a' }], { x: 1, y: 2 })).toBe('menu');
    expect(m.fns.showContextMenu).toHaveBeenCalledWith([{ label: 'a' }], { x: 1, y: 2 });
    expect(pageDeps.attachFolderAsk(project)).toBe('asked');
    expect(pageDeps.showNewSessionDialog(target, 'codex')).toBe('dialog');
    expect(m.fns.showNewSessionDialog).toHaveBeenCalledWith(target, 'codex');
    // The terminal launcher is the opener wrapper: the session to type in takes the keyboard.
    expect(pageDeps.launchTerminalSession(target)).toBe('launchTerminalSession:terminal-session');
    expect(await pageDeps.resolveDefaultSessionOptions(target)).toEqual({ model: 'x' });
  });

  test('the project page calls go through the project helpers and the routing', () => {
    expect(pageDeps.launchTargetFor(project)).toEqual({ id: 'target' });
    // The Mercurial tab's project reaches the rest of the app under its own id.
    pageDeps.launchTargetFor({ id: 'hg:p1' });
    expect(m.fns.launchTargetFor).toHaveBeenLastCalledWith(project);
    pageDeps.attachFolderAsk({ id: 'hg:p1' });
    expect(m.fns.attachFolderAsk).toHaveBeenLastCalledWith(project);
    expect(pageDeps.setProjectTab(project, 'git')).toBe('tab-set');
    expect(m.fns.setProjectTab).toHaveBeenCalledWith(project, 'git');
    expect(pageDeps.selectedProject()).toEqual({ id: 'p1' });
    expect(pageDeps.projectTab(project)).toBe('git');
    expect(pageDeps.projectGitView(project)).toBe('changes');
    expect(pageDeps.setProjectGitView(project, 'worktrees')).toBe('view-set');
    expect(m.fns.setProjectGitView).toHaveBeenCalledWith(project, 'worktrees');
    expect(pageDeps.showProjectTab(project, 'git')).toBe('shown');
    expect(pageDeps.renderOverview()).toBe('overview');
  });

  test('the Git views answer through their modules', () => {
    expect(pageDeps.gitTabState('p1')).toEqual({ selectedRepo: '/r' });
    expect(pageDeps.gitGraphState('p1')).toEqual({ open: true });
    expect(pageDeps.gitGraphSaveUiPrefs('p1', partly<GgState>({ selectedRepo: '/a' }))).toBe('saved');
    expect(m.fns.gitGraphSaveUiPrefs).toHaveBeenCalledWith('p1', partly<GgState>({ selectedRepo: '/a' }));
    expect(pageDeps.gitDiffLines({ files: [] })).toBe('<lines/>');
    expect(pageDeps.fileIconHtml('a.ts', { dir: false })).toBe('<i/>');
    expect(m.fns.fileIconHtml).toHaveBeenCalledWith('a.ts', { dir: false });
    expect(pageDeps.knOpenImpact(project, '/f', 'main', 'abc')).toBe('impact');
    expect(m.fns.knOpenImpact).toHaveBeenCalledWith(project, '/f', 'main', 'abc');
  });

  test('the session and icon helpers', () => {
    expect(pageDeps.sessionTitle(session)).toBe('Title');
    expect(pageDeps.sessionActivity(session)).toBe('working');
    expect(pageDeps.cliIcon(session, 12)).toBe('<cli/>');
    expect(m.fns.cliIcon).toHaveBeenCalledWith(session, 12);
    expect(pageDeps.terminalIcon(14)).toBe('<t/>');
    expect(m.fns.terminal).toHaveBeenCalledWith(14);
    expect(pageDeps.folderOpenIcon(16)).toBe('<f/>');
    expect(m.fns.folderOpen).toHaveBeenCalledWith(16);
  });

  test('the page has every view', () => {
    expect(Object.values(pageHas).every(Boolean)).toBe(true);
  });
});
