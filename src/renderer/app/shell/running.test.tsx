// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running sessions: dismissing a row with nothing behind it, the Stop button, the adaptive poll of the live PTYs, the
// running marks of the rows and the grid cards, the terminal header's status and the time-ago ticker. Collaborators are
// doubles; state, the scheduler and the page lookups are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { terminalEntry } from '../../../../testing/apptest-entry';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, first } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  setActiveSession: vi.fn(),
  refreshSidebar: vi.fn(),
  updateSearchActions: vi.fn(),
  destroySession: vi.fn(),
  forgetPersistedTerminalSession: vi.fn(),
  forgetTerminalHistory: vi.fn(),
  syncStoppedSession: vi.fn(),
  activeTaskView: vi.fn(),
  gridCards: vi.fn(),
  removeSessionFromTrees: vi.fn(),
  updateProjectStatusDots: vi.fn(),
  updateCommandCatalogButton: vi.fn(),
  updatePromptImproverButton: vi.fn(),
  commandsMain: vi.fn(),
  improverMain: vi.fn(),
  alertOnTarget: vi.fn(),
  confirmOnTarget: vi.fn(),
}));

vi.mock('./core', () => ({ setActiveSession: doubles.setActiveSession }));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar, updateSearchActions: doubles.updateSearchActions }));
vi.mock('../../terminal/terminal-manager', () => ({
  destroySession: doubles.destroySession,
  forgetPersistedTerminalSession: doubles.forgetPersistedTerminalSession,
  forgetTerminalHistory: doubles.forgetTerminalHistory,
}));
vi.mock('../../views/stopped-session/stopped-session', () => ({ syncStoppedSession: doubles.syncStoppedSession }));
vi.mock('../../views/task-runner/task-runner', () => ({ activeTaskView: doubles.activeTaskView }));
vi.mock('../../views/grid/grid-view', () => ({ gridCards: doubles.gridCards }));
vi.mock('../../views/projects/helpers-island', () => ({
  projectHelpers: () => ({ removeSessionFromTrees: doubles.removeSessionFromTrees, updateProjectStatusDots: doubles.updateProjectStatusDots }),
}));
vi.mock('../../views/commands/CommandPalette', () => ({ commandsMain: doubles.commandsMain }));
vi.mock('../../views/prompt-improver/PromptImproverMain', () => ({ improverMain: doubles.improverMain }));
vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: doubles.alertOnTarget, confirmOnTarget: doubles.confirmOnTarget }));

import { getChatDraft, setChatDraft } from '../../views/chat/chat-drafts';
import * as running from './running';
import { app, attentionSessions, ELEMENT_IDS, ideLostSessions, openSessions, pendingSessions, responseReadySessions, sessionBusyState, sessionEventTimes, sessionMap } from './state';
import type { AppProject, AppSession } from './state';
import * as grid from '../../views/grid/grid-view';
import * as stoppedSessions from '../../views/stopped-session/stopped-session';
import * as taskRunner from '../../views/task-runner/task-runner';
import * as sidebar from './sidebar-controls';
import { setSessionAwaiting } from '../../state/session-awaiting';
import { setRunningPage } from './seams';
import { unchecked } from '../../../../testing/stand-in';

setRunningPage({ grid, stoppedSessions, taskRunner, sidebar });

const api = { stopSession: vi.fn(), getActiveSessions: vi.fn(), forgetSessionLaunch: vi.fn() };

/** An element with a class, and the elements it holds. */
function child(tag: string, className: string, ...inside: Node[]): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...inside);
  return node;
}

const header = (id: keyof typeof ELEMENT_IDS) => byId(ELEMENT_IDS[id]);

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.commandsMain.mockReturnValue({ updateCommandCatalogButton: doubles.updateCommandCatalogButton });
  doubles.improverMain.mockReturnValue({ updatePromptImproverButton: doubles.updatePromptImproverButton });
  doubles.gridCards.mockReturnValue(new Map());
  setApi(api);
  for (const id of Object.values(ELEMENT_IDS)) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  app.activePtyIds = new Set();
  app.activeSessionId = null;
  app.gridViewActive = false;
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  for (const set of [attentionSessions, responseReadySessions, ideLostSessions]) set.clear();
  for (const map of [openSessions, pendingSessions, sessionBusyState, sessionEventTimes]) (map as Map<string, unknown>).clear();
  sessionMap().clear();
  dropApi();
});

describe('dismissing a row', () => {
  it('is for a pending session that has no live PTY', () => {
    pendingSessions.set('a', { session: { sessionId: 'a' }, projectPath: '/p' });
    expect(running.isDismissibleSession('a')).toBe(true);
    app.activePtyIds = new Set(['a']);
    expect(running.isDismissibleSession('a')).toBe(false);
    expect(running.isDismissibleSession('other')).toBe(false);
  });

  it('removes the row from every cache and tree, and forgets the history of a terminal that is not open', () => {
    const keep: AppSession = { sessionId: 'keep' };
    const gone: AppSession = { sessionId: 'a', type: 'terminal' };
    sessionMap().set('a', gone);
    pendingSessions.set('a', { session: gone, projectPath: '/p' });
    const project = { projectPath: '/p', sessions: [keep, gone] } as AppProject;
    app.cachedProjects = [project];
    app.cachedAllProjects = [{ projectPath: '/p', sessions: [gone] }];
    attentionSessions.add('a');
    responseReadySessions.add('a');
    setChatDraft('a', 'not sent');
    running.dismissSession('a');
    expect(getChatDraft('a')).toBe('');

    expect(project.sessions).toEqual([keep]);
    expect(app.cachedAllProjects[0]?.sessions).toEqual([]);
    expect(sessionMap().has('a')).toBe(false);
    expect(pendingSessions.has('a')).toBe(false);
    expect(doubles.removeSessionFromTrees).toHaveBeenCalledWith('a');
    expect(doubles.forgetTerminalHistory).toHaveBeenCalledWith('a');
    expect(doubles.forgetPersistedTerminalSession).toHaveBeenCalledWith('a');
    expect(doubles.destroySession).not.toHaveBeenCalled();
    expect(attentionSessions.has('a')).toBe(false);
    expect(responseReadySessions.has('a')).toBe(false);
    expect(doubles.refreshSidebar).toHaveBeenCalled();
    expect(doubles.setActiveSession).not.toHaveBeenCalled();
  });

  it('tells main to let go of what the session was started with, and goes on when main cannot be asked', async () => {
    sessionMap().set('f', { sessionId: 'f', type: 'claude' });
    api.forgetSessionLaunch.mockRejectedValueOnce(new Error('channel closed'));
    running.dismissSession('f');
    await vi.waitFor(() => expect(api.forgetSessionLaunch).toHaveBeenCalledWith('f'));
    expect(sessionMap().has('f')).toBe(false);
    api.forgetSessionLaunch.mockImplementationOnce(() => {
      throw new Error('no such member');
    });
    expect(() => running.dismissSession('g')).not.toThrow();
    await vi.waitFor(() => expect(api.forgetSessionLaunch).toHaveBeenLastCalledWith('g'));
  });

  it('closes the terminal that is open, and clears the header when the row was the active one', () => {
    sessionMap().set('b', { sessionId: 'b', type: 'claude' });
    openSessions.set('b', terminalEntry());
    app.activeSessionId = 'b';
    header('terminalHeader').style.display = '';
    running.dismissSession('b');
    expect(doubles.destroySession).toHaveBeenCalledWith('b');
    expect(doubles.forgetTerminalHistory).not.toHaveBeenCalled();
    expect(doubles.setActiveSession).toHaveBeenCalledWith(null);
    expect(header('terminalHeader').style.display).toBe('none');
    expect(header('placeholder').style.display).toBe('');
  });

  it('keeps the persisted terminal of a session that is not a raw terminal, and copes with a row the map lost', () => {
    sessionMap().set('c', { sessionId: 'c', type: 'claude' });
    running.dismissSession('c');
    running.dismissSession('never-there');
    expect(doubles.forgetTerminalHistory).toHaveBeenCalledTimes(2);
    expect(doubles.forgetPersistedTerminalSession).not.toHaveBeenCalled();
  });
});

describe('confirmAndStopSession', () => {
  it('does nothing when the user says no', async () => {
    doubles.confirmOnTarget.mockReturnValue(false);
    await running.confirmAndStopSession('a');
    expect(api.stopSession).not.toHaveBeenCalled();
    expect(doubles.refreshSidebar).not.toHaveBeenCalled();
  });

  it('stops the session, forgets its PTY and clears the header of the session that was shown', async () => {
    doubles.confirmOnTarget.mockReturnValue(true);
    api.stopSession.mockResolvedValue(null);
    app.activePtyIds = new Set(['a', 'b']);
    app.activeSessionId = 'a';
    header('terminalHeader').style.display = '';
    await running.confirmAndStopSession('a');
    expect(api.stopSession).toHaveBeenCalledWith('a');
    expect(doubles.alertOnTarget).not.toHaveBeenCalled();
    expect(app.activePtyIds).toEqual(new Set(['b']));
    expect(doubles.setActiveSession).toHaveBeenCalledWith(null);
    expect(header('terminalHeader').style.display).toBe('none');
    expect(doubles.refreshSidebar).toHaveBeenCalled();
  });

  it('says so when main could not confirm the stop, and keeps the view when another session or the grid is shown', async () => {
    doubles.confirmOnTarget.mockReturnValue(true);
    api.stopSession.mockResolvedValue({ unconfirmed: true, error: 'still running' });
    app.activeSessionId = 'other';
    await running.confirmAndStopSession('a');
    expect(doubles.alertOnTarget).toHaveBeenCalledWith('still running');
    expect(doubles.setActiveSession).not.toHaveBeenCalled();
    app.activeSessionId = 'a';
    app.gridViewActive = true;
    await running.confirmAndStopSession('a');
    expect(doubles.setActiveSession).not.toHaveBeenCalled();
  });
});

describe('the poll of the live PTYs', () => {
  it('reads the ids, stamps the new pending sessions, redraws the marks and polls again after the idle period', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    pendingSessions.set('fresh', { session: { sessionId: 'fresh' }, projectPath: '/p' });
    pendingSessions.set('restored', { session: { sessionId: 'restored' }, projectPath: '/p', restored: true });
    app.activePtyIds = new Set(['known']);
    api.getActiveSessions.mockResolvedValue(['known', 'fresh', 'restored', 'plain']);
    await running.pollActiveSessions();
    expect(app.activePtyIds).toEqual(new Set(['known', 'fresh', 'restored', 'plain']));
    expect(sessionEventTimes.get('fresh')).toBe(Date.parse('2026-01-01T00:00:00Z'));
    expect(sessionEventTimes.has('restored')).toBe(false);
    expect(sessionEventTimes.has('plain')).toBe(false);
    expect(doubles.syncStoppedSession).toHaveBeenCalled();
    expect(doubles.updateProjectStatusDots).toHaveBeenCalled();
    expect(doubles.updateSearchActions).toHaveBeenCalled();

    api.getActiveSessions.mockResolvedValue([]);
    await vi.advanceTimersByTimeAsync(2999);
    expect(api.getActiveSessions).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.getActiveSessions).toHaveBeenCalledTimes(2);
    expect(app.activePtyIds.size).toBe(0);
    await vi.advanceTimersByTimeAsync(29999);
    expect(api.getActiveSessions).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.getActiveSessions).toHaveBeenCalledTimes(3);
  });

  it('tells the listeners the ids it found, until one is stopped; a listener that throws does not stop the next poll', async () => {
    vi.useFakeTimers();
    const heard = vi.fn();
    const stop = running.afterActiveSessionsPoll(heard);
    api.getActiveSessions.mockResolvedValue(['a', 'b']);
    await running.pollActiveSessions();
    expect(heard).toHaveBeenCalledWith(['a', 'b']);
    stop();
    await running.pollActiveSessions();
    expect(heard).toHaveBeenCalledTimes(1);
    const broken = running.afterActiveSessionsPoll(() => {
      throw new Error('listener');
    });
    await running.pollActiveSessions();
    broken();
    await vi.advanceTimersByTimeAsync(3000);
    expect(api.getActiveSessions).toHaveBeenCalledTimes(4);
  });

  it('keeps going after main fails to answer', async () => {
    vi.useFakeTimers();
    api.getActiveSessions.mockRejectedValue(new Error('down'));
    await running.pollActiveSessions();
    expect(doubles.syncStoppedSession).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30000);
    expect(api.getActiveSessions).toHaveBeenCalledTimes(2);
  });
});

describe('the running marks', () => {
  function row(id: string, ...classes: string[]): HTMLElement {
    const item = document.createElement('div');
    item.className = ['session-item', ...classes].join(' ');
    item.dataset.sessionId = id;
    item.append(child('span', 'session-status-dot'));
    document.body.append(item);
    return item;
  }

  it('mark the rows that run, and the rows that are waiting for the user when they do not', () => {
    const live = row('live');
    const idle = row('idle', 'cli-busy');
    const bare = document.createElement('div');
    bare.className = 'session-item';
    bare.dataset.sessionId = 'bare';
    document.body.append(bare);
    app.activePtyIds = new Set(['live', 'bare']);
    attentionSessions.add('idle');
    responseReadySessions.add('idle');
    sessionBusyState.set('idle', true);
    running.updateRunningIndicators();
    expect(live.classList.contains('has-running-pty')).toBe(true);
    expect(live.querySelector('.session-status-dot')?.classList.contains('running')).toBe(true);
    expect(idle.classList.contains('has-running-pty')).toBe(false);
    expect(idle.classList.contains('cli-busy')).toBe(false);
    expect(idle.classList.contains('needs-attention')).toBe(true);
    expect(idle.classList.contains('response-ready')).toBe(true);
    expect(sessionBusyState.has('idle')).toBe(false);
    expect(bare.classList.contains('has-running-pty')).toBe(true);
  });

  it('mark the slug groups that have a running row, with a dot or without', () => {
    const withDot = document.createElement('div');
    withDot.className = 'slug-group';
    withDot.innerHTML = '<div class="session-item" data-session-id="live"></div><span class="slug-group-dot"></span>';
    const quiet = document.createElement('div');
    quiet.className = 'slug-group';
    quiet.innerHTML = '<div class="session-item"></div><span class="slug-group-dot running"></span>';
    const dotless = document.createElement('div');
    dotless.className = 'slug-group';
    document.body.append(withDot, quiet, dotless);
    app.activePtyIds = new Set(['live']);
    running.updateRunningIndicators();
    expect(withDot.querySelector('.slug-group-dot')?.classList.contains('running')).toBe(true);
    expect(quiet.querySelector('.slug-group-dot')?.classList.contains('running')).toBe(false);
  });

  it('mark the grid cards: busy, running or stopped, with the footer and the stop button', () => {
    const card = (complete: boolean) => {
      const node = document.createElement('div');
      if (complete) node.append(child('span', 'grid-card-dot'), child('div', 'grid-card-footer', document.createElement('span')), child('button', 'grid-card-stop-btn'));
      return node;
    };
    const busy = card(true);
    const live = card(true);
    const stopped = card(true);
    const bare = card(false);
    doubles.gridCards.mockReturnValue(
      new Map([
        ['busy', busy],
        ['live', live],
        ['stopped', stopped],
        ['bare', bare],
      ]),
    );
    app.activePtyIds = new Set(['busy', 'live']);
    sessionBusyState.set('busy', true);
    running.updateRunningIndicators();
    expect(busy.querySelector('.grid-card-dot')?.className).toBe('grid-card-dot busy');
    expect(live.querySelector('.grid-card-dot')?.className).toBe('grid-card-dot running');
    expect(stopped.querySelector('.grid-card-dot')?.className).toBe('grid-card-dot stopped');
    expect(live.querySelector('.grid-card-footer')?.children[0]?.textContent).toBe('Running');
    expect(stopped.querySelector('.grid-card-footer')?.children[0]?.textContent).toBe('Stopped');
    expect(first(live, '.grid-card-stop-btn').style.display).toBe('');
    expect(first(stopped, '.grid-card-stop-btn').style.display).toBe('none');
  });
});

describe('the terminal header', () => {
  it('stays as it is with no active session', () => {
    header('terminalHeaderStatus').textContent = 'kept';
    running.updateTerminalHeader();
    running.updatePtyTitle();
    expect(header('terminalHeaderStatus').textContent).toBe('kept');
    expect(doubles.updateCommandCatalogButton).not.toHaveBeenCalled();
  });

  it('says Stopped, Running or Running with the IDE off, with the stop button', () => {
    app.activeSessionId = 'a';
    running.updateTerminalHeader();
    expect(header('terminalHeaderStatus').textContent).toBe('Stopped');
    expect(header('terminalHeaderStatus').className).toBe('stopped');
    expect(header('terminalHeaderStatus').title).toBe('');
    expect(header('terminalStopBtn').style.display).toBe('none');

    app.activePtyIds = new Set(['a']);
    running.updateTerminalHeader();
    expect(header('terminalHeaderStatus').textContent).toBe('Running');
    expect(header('terminalHeaderStatus').className).toBe('running');
    expect(header('terminalStopBtn').style.display).toBe('');

    ideLostSessions.add('a');
    running.updateTerminalHeader();
    expect(header('terminalHeaderStatus').textContent).toBe('Running · IDE off');
    expect(header('terminalHeaderStatus').title).toContain('kept running while Axiboard was closed');
    expect(doubles.updateCommandCatalogButton).toHaveBeenCalledTimes(3);
    expect(doubles.updatePromptImproverButton).toHaveBeenCalledTimes(3);
  });

  it('works in a window without the command palette or the prompt improver', () => {
    doubles.commandsMain.mockReturnValue(null);
    doubles.improverMain.mockReturnValue(null);
    app.activeSessionId = 'a';
    running.updateTerminalHeader();
    expect(header('terminalHeaderStatus').textContent).toBe('Stopped');
  });

  it('shows the title the terminal set, and hides the line when it has none', () => {
    app.activeSessionId = 'a';
    openSessions.set('a', terminalEntry({ ptyTitle: 'vim' }));
    running.updatePtyTitle();
    expect(header('terminalHeaderPtyTitle').textContent).toBe('vim');
    expect(header('terminalHeaderPtyTitle').style.display).toBe('');
    openSessions.delete('a');
    running.updatePtyTitle();
    expect(header('terminalHeaderPtyTitle').textContent).toBe('');
    expect(header('terminalHeaderPtyTitle').style.display).toBe('none');
    header('terminalHeaderPtyTitle').remove();
    expect(() => running.updatePtyTitle()).not.toThrow();
    expect(document.getElementById('terminal-header-pty-title')).toBeNull();
  });
});

describe('startRunning', () => {
  it('arms the Stop button, the first poll and the time-ago ticker', async () => {
    vi.useFakeTimers();
    doubles.confirmOnTarget.mockReturnValue(false);
    api.getActiveSessions.mockResolvedValue([]);
    running.startRunning();
    const stop = header('terminalStopBtn');

    stop.click();
    expect(doubles.confirmOnTarget).not.toHaveBeenCalled();
    app.activeSessionId = 'a';
    doubles.activeTaskView.mockReturnValue({});
    stop.click();
    expect(doubles.confirmOnTarget).not.toHaveBeenCalled();
    doubles.activeTaskView.mockReturnValue(null);
    stop.click();
    expect(doubles.confirmOnTarget).toHaveBeenCalledWith('Stop this session?');

    await vi.advanceTimersByTimeAsync(30000);
    expect(api.getActiveSessions).toHaveBeenCalled();
  });

  it('rewrites the time-ago of the rows that show one, the ones with a time and a row', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
    api.getActiveSessions.mockResolvedValue([]);
    const withTime = (id: string, className: string) => {
      const item = document.createElement('div');
      item.id = `si-${id}`;
      const text = child('span', className);
      text.textContent = 'old';
      item.append(text);
      document.body.append(item);
      return text;
    };
    const counted = withTime('counted', 'session-time');
    const plain = withTime('plain', 'session-time');
    withTime('notime', 'other');
    sessionMap().set('counted', { sessionId: 'counted', modified: '2026-06-01T11:59:50Z', messageCount: 4 });
    sessionMap().set('plain', { sessionId: 'plain', modified: '2026-06-01T11:59:50Z' });
    sessionMap().set('unmodified', { sessionId: 'unmodified' });
    sessionMap().set('norow', { sessionId: 'norow', modified: '2026-06-01T11:59:50Z' });
    sessionMap().set('notime', { sessionId: 'notime', modified: '2026-06-01T11:59:50Z' });
    running.startRunning();
    await vi.advanceTimersByTimeAsync(30000);
    expect(counted.textContent).toMatch(/ · 4 msgs$/);
    expect(plain.textContent).not.toBe('old');
    expect(plain.textContent).not.toContain('msgs');
  });

  it('with the counter turned off, a sidebar row keeps only its time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-01T12:00:00Z'));
    api.getActiveSessions.mockResolvedValue([]);
    const item = document.createElement('div');
    item.id = 'si-counted';
    const time = child('span', 'session-time');
    item.append(time);
    document.body.append(item);
    sessionMap().set('counted', { sessionId: 'counted', modified: '2026-06-01T11:59:50Z', messageCount: 4 });
    app.hideSidebarMessageCount = true;
    running.startRunning();
    await vi.advanceTimersByTimeAsync(30000);
    expect(time.textContent).not.toBe('');
    expect(time.textContent).not.toContain('msgs');
    app.hideSidebarMessageCount = false;
  });

  it('an Overview card says Needs you while its session waits, looked at or not', async () => {
    const waiting = { state: 'ready' as const, value: { items: [{ sessionId: 'asks', session: '', kind: 'permission' }] }, readAt: 1 };
    setApi({ ...api, readOverviewSource: () => Promise.resolve(unchecked<never>(waiting)), onOverviewSourceChanged: () => () => {} });
    const card = child('div', 'ov-card', child('div', 'grid-card-footer', document.createElement('span')));
    doubles.gridCards.mockReturnValue(new Map([['asks', card]]));
    app.activePtyIds = new Set(['asks']);
    running.updateRunningIndicators();
    await vi.waitFor(() => expect(first(card, '.grid-card-footer > *').textContent).toBe('Needs you'));
  });
});

describe('a card of the Overview', () => {
  it('names the state its session is in, where a grid card only says whether it runs', () => {
    const cards = new Map<string, HTMLElement>();
    for (const id of ['asks', 'works', 'awaits', 'ready', 'idle', 'gone']) {
      cards.set(id, child('div', 'ov-card', child('div', 'grid-card-footer', document.createElement('span'))));
    }
    doubles.gridCards.mockReturnValue(cards);
    app.activePtyIds = new Set(['asks', 'works', 'awaits', 'ready', 'idle']);
    setSessionAwaiting('awaits', { since: 1, until: 2, for: [] }, null);
    attentionSessions.add('asks');
    sessionBusyState.set('works', true);
    responseReadySessions.add('ready');
    running.updateRunningIndicators();
    const said = [...cards.values()].map((card) => card.querySelector('span')?.dataset.state);
    setSessionAwaiting('awaits', null, null);
    expect(new Set(said).size).toBe(6);
    for (const card of cards.values()) expect(card.textContent).not.toBe('');
  });
});
