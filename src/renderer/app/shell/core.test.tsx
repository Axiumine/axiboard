// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's core (core.ts): the active session and what its change updates (in the main window, in a project window and in
// a session window), the slug groups that stay expanded, the remembered tab, and the plan viewer made at the start, with
// the open terminals that follow a change of the app theme. The panels and views it drives are stand-ins.
import { listState } from '../../views/sidebar/list-view';
import type { Terminal } from '@xterm/xterm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { setApi } from '../../../../testing/apptest-window';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import type { ViewerPanelOptions } from '../../views/viewer/viewer-panel';

const mocks = vi.hoisted(() => ({
  panels: [] as { element: unknown; options: ViewerPanelOptions }[],
  switchPanel: vi.fn(),
  updateCommandCatalogButton: vi.fn(),
  updatePromptImproverButton: vi.fn(),
  // What openFileHere answers: the panel of the tab the file opened in.
  openedPanel: { filePath: '/p/a.ts' },
  openFileHere: vi.fn((): Promise<{ filePath: string } | null> => Promise.resolve(mocks.openedPanel)),
  withReveal: vi.fn((_name: string, fn: unknown) => fn),
  taskLogViews: new Map<string, unknown>(),
  theme: { background: '#101010' },
}));

vi.mock('../../views/viewer/viewer-panel', () => ({
  // Called with new: a function that returns an object makes that object.
  ViewerPanel: function ViewerPanel(element: unknown, options: ViewerPanelOptions) {
    mocks.panels.push({ element, options });
    return { element, options };
  },
}));
vi.mock('../../views/files/files-view', () => ({ openFileHere: mocks.openFileHere, openDroppedFiles: vi.fn() }));
vi.mock('../../views/files/file-panel', () => ({ switchPanel: mocks.switchPanel }));
vi.mock('../../views/task-runner/task-log-view', () => ({ taskLogViews: mocks.taskLogViews }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: mocks.withReveal }));
vi.mock('../../terminal/terminal-themes', () => ({
  getTerminalTheme: () => 'dark',
  setTerminalTheme: () => mocks.theme,
  terminalContrast: () => 4.5,
}));
vi.mock('../../views/commands/CommandPalette', () => ({ commandsMain: () => ({ updateCommandCatalogButton: mocks.updateCommandCatalogButton }) }));
vi.mock('../../views/prompt-improver/PromptImproverMain', () => ({ improverMain: () => ({ updatePromptImproverButton: mocks.updatePromptImproverButton }) }));

import { sessionInFront } from '../../state/claude-accounts';
import { getExpandedSlugs, globals, planPanel, rememberedTab, saveExpandedSlugs, setActiveSession, startCore } from './core';
import { app, openSessions, setProjectWindowInfo, setSessionWindowInfo } from './state';

const api = { setFrontSession: vi.fn(), savePlan: vi.fn(() => Promise.resolve({ ok: true })) };

/** A terminal of which the app theme is all that is read and written: no theme yet, a contrast of 1. */
const fakeTerminal = (): Terminal => partly<Terminal>({ options: partly<Terminal['options']>({ minimumContrastRatio: 1 }) });

beforeEach(() => {
  setApi(api);
  sessionStorage.clear();
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  setProjectWindowInfo(null);
  setSessionWindowInfo(null);
  document.body.innerHTML = '';
  openSessions.clear();
  mocks.taskLogViews.clear();
});

describe('setActiveSession', () => {
  test('in the main window it is kept for the next start, told to the main process and followed by the panels', () => {
    setActiveSession('s1');
    expect(app.activeSessionId).toBe('s1');
    expect(sessionInFront.get()).toBe('s1');
    expect(api.setFrontSession).toHaveBeenCalledWith('s1');
    expect(sessionStorage.getItem('activeSessionId')).toBe('s1');
    expect(localStorage.getItem('activeSessionId')).toBe('s1');
    expect(mocks.switchPanel).toHaveBeenCalledWith('s1');
    expect(mocks.updateCommandCatalogButton).toHaveBeenCalledTimes(1);
    expect(mocks.updatePromptImproverButton).toHaveBeenCalledTimes(1);

    setActiveSession(null);
    expect(app.activeSessionId).toBeNull();
    expect(api.setFrontSession).toHaveBeenLastCalledWith(null);
    expect(sessionStorage.getItem('activeSessionId')).toBeNull();
    expect(localStorage.getItem('activeSessionId')).toBeNull();
    expect(mocks.switchPanel).toHaveBeenLastCalledWith(null);
  });

  test('without the setter of the main process nothing is told to it', () => {
    setApi({});
    setActiveSession('s2');
    expect(app.activeSessionId).toBe('s2');
    expect(api.setFrontSession).not.toHaveBeenCalled();
  });

  test('a project window only follows the session: nothing is saved, no panel changes', () => {
    setProjectWindowInfo({ projectId: 'p1' });
    setActiveSession('s3');
    expect(app.activeSessionId).toBe('s3');
    expect(api.setFrontSession).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('activeSessionId')).toBeNull();
    expect(mocks.switchPanel).not.toHaveBeenCalled();
  });

  test('a session window follows its session in its panels, and saves nothing of it', () => {
    setSessionWindowInfo({ sessionId: 's4' });
    setActiveSession('s4');
    setActiveSession(null);
    expect(api.setFrontSession).not.toHaveBeenCalled();
    expect(localStorage.getItem('activeSessionId')).toBeNull();
    expect(mocks.switchPanel).toHaveBeenCalledTimes(2);
  });
});

describe('what the shell remembers', () => {
  test('the slug groups that are open are kept for a reload, and a reload that finds nothing readable has none', () => {
    document.body.innerHTML = '<div class="slug-group" id="open-one"></div><div class="slug-group collapsed" id="closed"></div><div class="slug-group"></div>';
    saveExpandedSlugs();
    expect(sessionStorage.getItem('expandedSlugs')).toBe('["open-one"]');
    expect([...getExpandedSlugs()]).toEqual(['open-one']);
    sessionStorage.setItem('expandedSlugs', 'not json');
    expect(getExpandedSlugs().size).toBe(0);
    sessionStorage.removeItem('expandedSlugs');
    expect(getExpandedSlugs().size).toBe(0);
  });

  test('the tabs remembered: Terminals, Agents and Projects, which is also what a new computer opens on', () => {
    expect(rememberedTab()).toBe('projects');
    localStorage.setItem('lastTab', 'terminals');
    expect(rememberedTab()).toBe('sessions');
    localStorage.setItem('lastTab', 'agents');
    expect(rememberedTab()).toBe('agents');
    // The tab of sessions of an earlier version: all the sessions, on the Projects tab.
    localStorage.setItem('lastTab', 'sessions');
    expect(rememberedTab()).toBe('projects');
    expect(localStorage.getItem('lastTab')).toBe('projects');
    expect(listState.get().view).toBe('sessions');
    localStorage.setItem('lastTab', 'projects');
    expect(rememberedTab()).toBe('projects');
    localStorage.setItem('lastTab', 'stats');
    expect(rememberedTab()).toBe('projects');
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(rememberedTab()).toBe('projects');
    get.mockRestore();
    expect(Object.keys(globals)).toEqual(['setActiveSession', 'getExpandedSlugs', 'saveExpandedSlugs', 'rememberedTab']);
  });
});

describe('startCore', () => {
  test('makes the plan viewer, forgets the old grid, and lets the open terminals follow the app theme', async () => {
    document.body.innerHTML = '<div id="plan-viewer"></div>';
    localStorage.setItem('gridViewActive', 'true');
    expect(planPanel()).toBeNull();
    startCore();
    const made = mocks.panels.at(0);
    if (!made) throw new Error('the plan viewer was not made');
    expect(planPanel()).not.toBeNull();
    expect(made.element).toBe(document.getElementById('plan-viewer'));
    expect(made.options).toMatchObject({ copyPath: true, language: 'markdown', storageKey: 'markdownPreviewMode', previewByDefault: true });
    expect(localStorage.getItem('gridViewActive')).toBeNull();

    await must(made.options.onSave)('/p/plan.md', 'text');
    expect(api.savePlan).toHaveBeenCalledWith('/p/plan.md', 'text');
    // The version the viewer holds the file to goes with the save.
    await must(made.options.onSave)('/p/plan.md', 'more', { expectedVersion: 'v1' });
    expect(api.savePlan).toHaveBeenLastCalledWith('/p/plan.md', 'more', { expectedVersion: 'v1' });
    const opened = await must(made.options.openLinked)('/p/a.ts', { line: 3, column: 1 });
    expect(opened).toBe(mocks.openedPanel);
    expect(mocks.openFileHere).toHaveBeenCalledWith('/p/a.ts', { line: 3, column: 1 });
    // A file that could not be opened gives no panel.
    mocks.openFileHere.mockResolvedValueOnce(null);
    expect(await must(made.options.openLinked)('/p/gone.ts', {})).toBeUndefined();

    const terminal = fakeTerminal();
    const element = document.createElement('div');
    openSessions.set('a', terminalEntry({ terminal, element }));
    const logTerminal = fakeTerminal();
    const logElement = document.createElement('div');
    mocks.taskLogViews.set('log', { terminal: logTerminal, element: logElement });
    window.dispatchEvent(new Event('app-theme-changed'));
    for (const [t, e] of [
      [terminal, element],
      [logTerminal, logElement],
    ] as const) {
      expect(t.options.theme).toBe(mocks.theme);
      expect(t.options.minimumContrastRatio).toBe(4.5);
      expect(e.style.backgroundColor).not.toBe('');
    }
  });
});
