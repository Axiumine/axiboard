// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area with no session: the latest sessions with what each waits for, and the two ways to start.
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { mountIsland, unmountIsland } from '../../app/mount';
import { app, attentionSessions, responseReadySessions, sessionBusyState } from '../../app/shell/state';
import { setSessionAwaiting } from '../../state/session-awaiting';
import { installStartPage } from './install';
import { latestSessions } from './latest';
import { StartPage } from './StartPage';

const doubles = vi.hoisted(() => ({ openSession: vi.fn(), selectSession: vi.fn(), newSession: vi.fn(), newProject: vi.fn(), running: new Set<string>() }));
vi.mock('../../app/shell/open-session', () => ({ openSession: doubles.openSession }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: doubles.selectSession }));
vi.mock('../overview/panel', () => ({ overviewPanel: () => ({ showOverviewNewSession: doubles.newSession }) }));
vi.mock('../new-project/NewProjectDialog', () => ({ showNewProjectDialog: doubles.newProject }));
vi.mock('../sidebar/sessions/model', () => ({ isSessionRunning: (id: string) => doubles.running.has(id) }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession: (s: { sessionId: string }) => (s.sessionId === 'ask' ? { project: { name: 'Fernwood Shop' } } : null) }) }));

const at = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
const session = (sessionId: string, minutes: number, extra: object = {}) => ({ sessionId, summary: sessionId, projectPath: '/work/tidewater-api', modified: at(minutes), ...extra });

const host = (): HTMLElement => must(document.getElementById('start-page'));
const byLabel = (label: string): HTMLButtonElement => must(host().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`));

beforeEach(() => {
  document.body.innerHTML = '<div id="start-page"><p>Select</p></div>';
  app.cachedAllProjects = partly<typeof app.cachedAllProjects>([{ projectPath: '/work/tidewater-api', sessions: [session('ask', 90), session('done', 5), session('open', 10), session('gone', 20), session('term', 30, { type: 'terminal' }), session('old', 500), session('put-away', 1, { archived: 1 })] }]);
  attentionSessions.add('ask');
  responseReadySessions.add('done');
  doubles.running.add('open');
});

afterEach(() => {
  act(() => {
    unmountIsland(host(), { sync: true });
  });
  attentionSessions.clear();
  responseReadySessions.clear();
  sessionBusyState.clear();
  doubles.running.clear();
  vi.clearAllMocks();
});

test('what waits for an answer is first, then the latest, four in all', () => {
  expect(latestSessions().map((one) => [one.title, one.action])).toEqual([
    ['ask', 'Answer'],
    ['done', 'Read'],
    ['open', 'Open'],
    ['gone', 'Resume'],
  ]);
  expect(latestSessions().map((one) => one.project)).toEqual(['Fernwood Shop', 'tidewater-api', 'tidewater-api', 'tidewater-api']);
  sessionBusyState.set('gone', true);
  expect(latestSessions()[3]?.says).toBe('working');
  setSessionAwaiting('open', { since: 1, until: 2, for: [] }, null);
  expect(latestSessions()[2]).toMatchObject({ state: 'awaiting', says: 'awaiting', action: 'Open' });
  setSessionAwaiting('open', null, null);
});

test('each row has its action, one of them filled', () => {
  act(() => {
    mountIsland(host(), <StartPage />, { sync: true });
  });
  expect(host().querySelectorAll('.start-action.is-filled')).toHaveLength(1);
  byLabel('Answer: ask').click();
  byLabel('Resume: gone').click();
  must(host().querySelector<HTMLElement>('.start-words')).click();
  expect(doubles.selectSession).toHaveBeenCalledTimes(2);
  expect(doubles.openSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'gone' }));
  const [newSession, newProject] = [...host().querySelectorAll<HTMLElement>('.start-card')];
  must(newSession).click();
  must(newProject).click();
  expect(doubles.newSession).toHaveBeenCalledWith(newSession);
  expect(doubles.newProject).toHaveBeenCalled();
});

test('with no session yet, only the two ways to start; a terminal that ended is opened', () => {
  app.cachedAllProjects = partly<typeof app.cachedAllProjects>([{ projectPath: '/work/tidewater-api', sessions: [session('term', 1, { type: 'terminal' })] }]);
  expect(latestSessions()[0]?.action).toBe('Open');
  app.cachedAllProjects = partly<typeof app.cachedAllProjects>([]);
  act(() => {
    installStartPage();
  });
  expect(host().textContent).not.toContain('Pick up where you left off');
  expect(host().querySelectorAll('.start-card')).toHaveLength(2);
});

test('a page over the placeholder takes the start page out of reach, and gives it back', async () => {
  document.body.innerHTML = '<div id="main"><div id="placeholder"><div id="start-page"></div></div><div id="project-viewer" style="display: none"></div><div id="jsonl-viewer" style="display: none"></div></div>';
  act(() => {
    installStartPage();
  });
  const byId = (id: string): HTMLElement => must(document.getElementById(id));
  const inert = async (): Promise<boolean> => {
    await Promise.resolve();
    return byId('placeholder').inert;
  };
  expect(await inert()).toBe(false);
  byId('project-viewer').style.display = 'flex';
  expect(await inert()).toBe(true);
  // On the Session tab the project's page is its header alone: the start page is in sight under it.
  byId('main').classList.add('project-working');
  expect(await inert()).toBe(false);
  byId('jsonl-viewer').style.display = 'flex';
  expect(await inert()).toBe(true);
  byId('jsonl-viewer').style.display = 'none';
  expect(await inert()).toBe(false);
});

test('a session with no name and no folder has a row with neither', () => {
  app.cachedAllProjects = partly<typeof app.cachedAllProjects>([{ projectPath: '', sessions: [{ sessionId: 'bare', modified: at(1) }] }]);
  expect(latestSessions()).toMatchObject([{ title: '', project: '' }]);
});
