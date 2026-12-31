// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the command palette goes by name (palette-jumps.ts): the project's tabs on screen, the projects, the open sessions.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  viewer: null as HTMLElement | null,
  projectWindow: false,
  sessionWindow: false,
  selected: [] as unknown[][],
  shown: [] as string[],
  projects: [
    { id: 'p1', name: 'Shop' },
    { id: 'p2', name: 'Api' },
  ],
  open: new Map<string, unknown>(),
  sessions: new Map<string, Record<string, unknown>>(),
}));
vi.mock('../../app/shell/state', () => ({
  app: {
    get cachedProjectTree() {
      return { projects: h.projects };
    },
  },
  openSessions: h.open,
  sessionMap: () => h.sessions,
}));
vi.mock('../../app/shell/window-mode', () => ({ projectWindow: () => h.projectWindow, sessionWindow: () => h.sessionWindow }));
vi.mock('../../terminal/terminal-manager', () => ({
  showSession: (id: string) => {
    h.shown.push(id);
  },
}));
vi.mock('../project-page/shell-state', () => ({ projectViewerEl: () => h.viewer }));
vi.mock('../projects/drawers-render', () => ({
  selectProject: (...args: unknown[]) => {
    h.selected.push(args);
  },
}));
const openAgentPage = vi.hoisted(() => vi.fn());
vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage }));
vi.mock('../sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));

import { pick } from '../../../../testing/dom-query';
import { partly } from '../../../../testing/stand-in';
import { agentsData } from '../agent-profiles/agents-view-state';
import { paletteJumps, sessionsByName } from './palette-jumps';

const labels = () => paletteJumps().map((jump) => jump.label);
const run = (label: string) =>
  paletteJumps()
    .find((jump) => jump.label === label)
    ?.run();

beforeEach(() => {
  Object.assign(h, { viewer: null, projectWindow: false, sessionWindow: false, selected: [], shown: [] });
  h.open.clear();
  h.sessions.clear();
});

describe('the places', () => {
  test('the tabs of the project on screen, the projects and the named sessions, each with what it does', () => {
    const viewer = document.createElement('div');
    h.viewer = viewer;
    viewer.innerHTML = '<button class="ws-tab" data-tab="git"> Git </button><button class="ws-tab" data-tab="hidden">Hidden</button><button class="ws-tab" data-tab="empty"> </button><button class="ws-tab">No tab</button>';
    const tab = (name: string) => pick(viewer, `[data-tab="${name}"]`);
    for (const name of ['git', 'empty']) Object.defineProperty(tab(name), 'getClientRects', { value: () => [{}] });
    Object.defineProperty(tab('hidden'), 'getClientRects', { value: () => [] });
    const clicked = vi.fn();
    tab('git').addEventListener('click', clicked);
    h.open.set('s1', {}).set('s2', {}).set('s3', {});
    h.sessions.set('s1', { name: 'Fix login' }).set('s2', { name: '', aiTitle: 'Plan the release' });
    expect(labels()).toEqual(['Go to tab Git', 'Go to project Shop', 'Go to project Api', 'Go to session Fix login', 'Go to session Plan the release']);
    expect(paletteJumps().map((jump) => jump.group)).toEqual(['Project', 'Projects', 'Projects', 'Sessions', 'Sessions']);
    run('Go to tab Git');
    run('Go to project Api');
    run('Go to session Plan the release');
    expect(clicked).toHaveBeenCalledOnce();
    expect(h.selected).toEqual([['p2', {}]]);
    expect(h.shown).toEqual(['s2']);
    // On their own (>!), by the name alone and with the same id, so that either one is remembered as the same.
    expect(sessionsByName().map(({ id, label }) => [id, label])).toEqual([
      ['session:s1', 'Fix login'],
      ['session:s2', 'Plan the release'],
    ]);
  });

  test('a window of a project or of a session lists no project; no page on screen, no tab; a summary names a session too', () => {
    h.projectWindow = true;
    h.open.set('s1', {});
    h.sessions.set('s1', { summary: 'Old talk' });
    expect(labels()).toEqual(['Go to session Old talk']);
    h.projectWindow = false;
    h.sessionWindow = true;
    expect(labels()).toEqual(['Go to session Old talk']);
  });
});

describe('the agents', () => {
  const before = agentsData.get();

  test("the main window goes to an agent's page; a project or session window offers none", () => {
    agentsData.set({ ...before, rows: [partly<(typeof before.rows)[number]>({ id: 'a1', name: 'Reviewer' })] });
    expect(labels()).toContain('Go to agent Reviewer');
    run('Go to agent Reviewer');
    expect(openAgentPage).toHaveBeenCalledWith('a1');
    for (const window of ['projectWindow', 'sessionWindow'] as const) {
      Object.assign(h, { projectWindow: false, sessionWindow: false, [window]: true });
      expect(labels()).not.toContain('Go to agent Reviewer');
    }
    agentsData.set(before);
  });
});

test('a session of an agent is named with its agent, so that typing that name finds it', () => {
  h.open.set('s1', {});
  h.sessions.set('s1', { name: 'Fix login', agentName: 'Reviewer' });
  expect(sessionsByName().map((jump) => jump.label)).toEqual(['Fix login · Reviewer']);
});
