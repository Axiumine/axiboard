// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that is not running: what a click on it does, the panel under its messages, Resume, and the earlier messages loaded above them.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { api, byId, m, resetPanelPage, stopped, text } from './stopped-session.scenarios';

vi.mock('../../app/shell/activity', async () => (await import('./stopped-session.scenarios')).activityModule);
vi.mock('../../app/shell/open-session', async () => (await import('./stopped-session.scenarios')).openSessionModule);
vi.mock('../../app/shell/state', async () => (await import('./stopped-session.scenarios')).stateModule);
vi.mock('../dialogs/dialogs', async () => (await import('./stopped-session.scenarios')).dialogsModule);
const overview = vi.hoisted(() => ({ isUnsaved: false, leave: vi.fn<() => Promise<boolean>>() }));
vi.mock('../overview/edit/leave', () => ({ isOverviewUnsaved: () => overview.isUnsaved, leaveOverview: overview.leave }));
const terminals = vi.hoisted(() => ({ showSession: vi.fn<(id: string) => void>() }));
vi.mock('../../terminal/terminal-manager', () => terminals);
vi.mock('../projects/menus-items', async () => (await import('./stopped-session.scenarios')).menusModule);
vi.mock('../transcript/viewer', async () => (await import('./stopped-session.scenarios')).viewerModule);

import { hideStoppedSession, resetStoppedSession, loadEarlierMessages, resumeStoppedSession, selectSession, showStoppedSession, stoppedSessionShown, syncStoppedSession, wrapSelectSession } from './stopped-session';
import type { SessionReadAnswer } from '../../../common/ipc/types';

beforeEach(() => {
  resetPanelPage(resetStoppedSession);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('selectSession', () => {
  test('a plain terminal opens, even one that is archived', async () => {
    const session = stopped({ type: 'terminal', archived: 1 });
    await selectSession(session);
    expect(m.openSession).toHaveBeenCalledWith(session);
    expect(api.readSessionEnd).not.toHaveBeenCalled();
  });

  test('a CLI the user added that ended is shown as it is, and starts again only when its terminal is gone', async () => {
    const session = stopped({ type: 'terminal', otherCli: { id: 'mine', name: 'Mine' } });
    m.openSessions.set('s1', { closed: true });
    await selectSession(session);
    expect(terminals.showSession.mock.calls).toEqual([['s1']]);
    expect(m.openSession).not.toHaveBeenCalled();
    m.openSessions.set('s1', {});
    await selectSession(session);
    m.openSessions.delete('s1');
    await selectSession(session);
    expect(m.openSession).toHaveBeenCalledTimes(2);
    expect(terminals.showSession).toHaveBeenCalledOnce();
  });

  test('a session whose terminal is here opens, and forgets that it was shown by its messages', async () => {
    await showStoppedSession(stopped());
    m.openSessions.set('s1', { closed: true });
    expect(stoppedSessionShown('s1')).toBe(true);
    m.openSessions.set('s1', {});
    await selectSession(stopped());
    expect(m.openSession).toHaveBeenCalledOnce();
    m.openSessions.set('s1', { closed: true });
    expect(stoppedSessionShown('s1')).toBe(false);
  });

  test('a session main says is running opens', async () => {
    api.getActiveSessions.mockResolvedValue(['s1']);
    await selectSession(stopped());
    expect(m.openSession).toHaveBeenCalledOnce();
  });

  test('a session that is not running, or archived, shows its messages and does not start', async () => {
    m.openSessions.set('s1', { closed: true });
    await selectSession(stopped());
    expect(m.openSession).not.toHaveBeenCalled();
    expect(api.readSessionEnd).toHaveBeenCalledWith('s1', 500);
    api.readSessionEnd.mockClear();
    await selectSession(stopped({ sessionId: 's2', archived: 1 }));
    expect(api.getActiveSessions).toHaveBeenCalledTimes(1);
    expect(api.readSessionEnd).toHaveBeenCalledWith('s2', 500);
  });

  test('when main cannot say, the state of the app does', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.getActiveSessions.mockRejectedValue(new Error('no answer'));
    m.app.activePtyIds = new Set(['s1']);
    await selectSession(stopped());
    expect(m.openSession).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
    await selectSession(stopped({ sessionId: 's9' }));
    expect(m.openSession).toHaveBeenCalledOnce();
  });

  test('another pick while main answers wins', async () => {
    let answer: (ids: string[]) => void = () => {};
    api.getActiveSessions.mockReturnValueOnce(
      new Promise((done) => {
        answer = done;
      }),
    );
    const first = selectSession(stopped());
    await selectSession(stopped({ type: 'terminal', sessionId: 's2' }));
    answer(['s1']);
    await first;
    expect(m.openSession).toHaveBeenCalledTimes(1);
    expect(m.openSession.mock.calls.at(0)?.[0]).toMatchObject({ sessionId: 's2' });
  });

  test.each([
    [true, 1],
    [false, 0],
  ])('an Overview that is not saved is asked about before the session takes its place (leaves: %s)', async (leaves, opened) => {
    overview.isUnsaved = true;
    overview.leave.mockResolvedValue(leaves);
    await selectSession(stopped({ type: 'terminal' }));
    overview.isUnsaved = false;
    expect(m.openSession).toHaveBeenCalledTimes(opened);
  });

  test('a wrapper goes around the pick', async () => {
    const seen: string[] = [];
    wrapSelectSession((current) => async (session) => {
      seen.push(session.sessionId);
      await current(session);
    });
    await selectSession(stopped({ type: 'terminal' }));
    expect(seen).toEqual(['s1']);
    expect(m.openSession).toHaveBeenCalledOnce();
  });
});

describe('stoppedSessionShown', () => {
  test('true for a session shown by its messages that has no terminal, or a closed one', async () => {
    expect(stoppedSessionShown('s1')).toBe(false);
    await showStoppedSession(stopped());
    expect(stoppedSessionShown('s1')).toBe(true);
    m.openSessions.set('s1', { closed: true });
    expect(stoppedSessionShown('s1')).toBe(true);
    m.openSessions.set('s1', {});
    expect(stoppedSessionShown('s1')).toBe(false);
  });
});

describe('showStoppedSession', () => {
  test('opens the viewer, shows the panel, then the entries it read', async () => {
    const body = byId('jsonlViewerBody');
    Object.defineProperty(body, 'scrollHeight', { value: 900, configurable: true });
    await showStoppedSession(stopped());
    expect(m.openJsonlViewer).toHaveBeenCalledOnce();
    expect(m.clearNotifications).toHaveBeenCalledWith('s1');
    expect(m.renderEntries).toHaveBeenCalledWith([{ id: 'e1' }]);
    expect(byId('stopped-session').hidden).toBe(false);
    expect(body.scrollTop).toBe(900);
    expect(m.search?.refresh).toHaveBeenCalledOnce();
  });

  test('a session that never wrote its transcript has no messages and can still be resumed', async () => {
    api.readSessionEnd.mockResolvedValue({ error: 'Session not found in cache' });
    await showStoppedSession(stopped());
    expect(m.renderEntries).toHaveBeenCalledWith([]);
    expect(m.setBodyMessage).not.toHaveBeenCalled();
  });

  test('another error is said in the viewer', async () => {
    api.readSessionEnd.mockResolvedValue({ error: 'disk gone' });
    await showStoppedSession(stopped());
    expect(m.setBodyMessage).toHaveBeenCalledWith('Error loading messages: disk gone');
    expect(m.renderEntries).not.toHaveBeenCalled();
    expect(m.search?.refresh).toHaveBeenCalledOnce();
    m.search = null;
    api.readSessionEnd.mockRejectedValue(new Error('no answer'));
    await showStoppedSession(stopped({ sessionId: 's2' }));
    expect(m.setBodyMessage).toHaveBeenLastCalledWith('Error loading messages: no answer');
  });

  test('a read that fails with no message shows no messages and says nothing', async () => {
    api.readSessionEnd.mockRejectedValue('offline');
    await showStoppedSession(stopped());
    expect(m.renderEntries).toHaveBeenCalledWith([]);
    expect(m.setBodyMessage).not.toHaveBeenCalled();
  });

  test('an answer for a view that is no longer current is dropped', async () => {
    m.current = false;
    await showStoppedSession(stopped());
    expect(m.renderEntries).not.toHaveBeenCalled();
    expect(m.setBodyMessage).not.toHaveBeenCalled();
  });

  test('an end with nothing in it and no search to refresh', async () => {
    m.search = null;
    api.readSessionEnd.mockResolvedValue({});
    api.readSessionPlace.mockResolvedValue({});
    await showStoppedSession(stopped());
    expect(m.renderEntries).toHaveBeenCalledWith([]);
    expect(byId('load-earlier').hidden).toBe(true);
  });

  test('the messages are there before it is known how many come first, and the button once it is', async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [{ id: 'e1' }], cursor: 90, shown: 1, messages: 1 });
    let counted: (place: SessionReadAnswer) => void = () => {};
    api.readSessionPlace.mockReturnValueOnce(
      new Promise((done) => {
        counted = done;
      }),
    );
    const showing = showStoppedSession(stopped());
    await vi.waitFor(() => expect(api.readSessionPlace).toHaveBeenCalledWith('s1', 90, 1, 1));
    expect(m.renderEntries).toHaveBeenCalledWith([{ id: 'e1' }]);
    expect(byId('load-earlier').hidden).toBe(true);
    counted({ before: 5, earlier: 25 });
    await showing;
    expect(byId('load-earlier').hidden).toBe(false);
    byId('jsonlViewerBody').scrollTop = 0;
    await loadEarlierMessages(10);
    expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 5, 10);
  });

  test('a count that fails, or comes for a view left meanwhile, changes nothing', async () => {
    api.readSessionEnd.mockResolvedValue({ entries: [{ id: 'e1' }], cursor: 90, shown: 1, messages: 1 });
    api.readSessionPlace.mockRejectedValueOnce(new Error('gone')).mockResolvedValueOnce({ error: 'unreadable' }).mockResolvedValueOnce(null);
    for (let i = 0; i < 3; i++) await showStoppedSession(stopped());
    expect(byId('load-earlier').hidden).toBe(true);
    expect(text('stopped-error')).toBe('');
    api.readSessionPlace.mockImplementationOnce(() => {
      m.current = false;
      return Promise.resolve({ before: 5, earlier: 25 });
    });
    await showStoppedSession(stopped());
    expect(byId('load-earlier').hidden).toBe(true);
  });

  test('hiding the panel, and a sync of the running sessions', async () => {
    syncStoppedSession();
    expect(byId('stopped-session').hidden).toBe(true);
    await showStoppedSession(stopped());
    m.app.activePtyIds = new Set(['s1']);
    syncStoppedSession();
    expect(text('stopped-state')).toBe('Open');
    expect(text('stopped-resume')).toBe('Open');
    expect(byId('stopped-options').hidden).toBe(true);
    m.app.activePtyIds = new Set();
    syncStoppedSession();
    expect(text('stopped-state')).toBe('Closed');
    expect(text('stopped-resume')).toBe('Resume');
    expect(byId('stopped-options').hidden).toBe(false);
    hideStoppedSession();
    expect(byId('stopped-session').hidden).toBe(true);
  });

  test('the panel shows the session as the lists have it now', async () => {
    await showStoppedSession(stopped());
    m.sessions.set('s1', { sessionId: 's1', archived: 1 });
    m.app.activePtyIds = new Set(['s1']);
    syncStoppedSession();
    expect(text('stopped-state')).toBe('Archived');
    expect(text('stopped-resume')).toBe('Unarchive & resume');
    expect(byId('stopped-options').hidden).toBe(false);
  });

  test('Fork is for the harnesses that can', async () => {
    await showStoppedSession(stopped({ runtime: 'opencode' }));
    expect(byId('stopped-fork').hidden).toBe(true);
    await showStoppedSession(stopped({ runtime: 'codex' }));
    expect(byId('stopped-fork').hidden).toBe(false);
  });
});

describe('the buttons of the panel', () => {
  test('Resume starts the session, Options asks how, Fork forks it in place', async () => {
    await showStoppedSession(stopped());
    byId('stopped-resume').click();
    await vi.waitFor(() => {
      expect(m.openSession).toHaveBeenCalledOnce();
    });
    byId('stopped-options').click();
    expect(m.showResumeSessionDialog).toHaveBeenCalledWith(stopped(), resumeStoppedSession);
    byId('stopped-fork').click();
    expect(m.forkSessionInPlace).toHaveBeenCalledWith(stopped());
  });

  test('with no session shown they do nothing', async () => {
    await showStoppedSession(stopped());
    hideStoppedSession();
    byId('stopped-resume').click();
    byId('stopped-options').click();
    byId('stopped-fork').click();
    expect(m.openSession).not.toHaveBeenCalled();
    expect(m.showResumeSessionDialog).not.toHaveBeenCalled();
    expect(m.forkSessionInPlace).not.toHaveBeenCalled();
  });
});

describe('resumeStoppedSession', () => {
  test('nothing shown, nothing to resume', async () => {
    await resumeStoppedSession(stopped());
    expect(m.openSession).not.toHaveBeenCalled();
  });

  test('opens the session with the options, saying a failure itself, and forgets it was shown by its messages', async () => {
    const session = stopped();
    await showStoppedSession(session);
    await resumeStoppedSession(session, { model: 'x' });
    expect(m.openSession).toHaveBeenCalledWith(session, { model: 'x' }, { showFailure: false });
    expect(stoppedSessionShown('s1')).toBe(false);
    expect(text('stopped-error')).toBe('');
  });

  test('a second Resume while the first one runs does nothing', async () => {
    const session = stopped();
    await showStoppedSession(session);
    let finish: (value: unknown) => void = () => {};
    m.openSession.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    const first = resumeStoppedSession(session);
    expect(byId('stopped-resume').hasAttribute('disabled')).toBe(true);
    await resumeStoppedSession(session);
    expect(m.openSession).toHaveBeenCalledTimes(1);
    finish(undefined);
    await first;
    expect(byId('stopped-resume').hasAttribute('disabled')).toBe(false);
  });

  test('an archived session is taken out of the archive first, and stays if that fails', async () => {
    const session = stopped({ archived: 1 });
    await showStoppedSession(session);
    m.unarchiveSession.mockResolvedValueOnce(false);
    await resumeStoppedSession(session);
    expect(m.openSession).not.toHaveBeenCalled();
    await resumeStoppedSession(session);
    expect(m.openSession).toHaveBeenCalledOnce();
  });

  test('an error of the open is shown in the panel, and so is one that is thrown', async () => {
    const session = stopped();
    await showStoppedSession(session);
    m.openSession.mockResolvedValueOnce({ error: 'No CLI.' });
    await resumeStoppedSession(session);
    expect(text('stopped-error')).toBe('No CLI.');
    expect(stoppedSessionShown('s1')).toBe(true);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    m.openSession.mockRejectedValueOnce(new Error('spawn failed'));
    await resumeStoppedSession(session);
    expect(text('stopped-error')).toBe('spawn failed');
    expect(warn).toHaveBeenCalledOnce();
  });

  test('a panel that moved on to another session is not painted for the old one', async () => {
    const session = stopped();
    await showStoppedSession(session);
    let finish: (value: unknown) => void = () => {};
    m.openSession.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    const resuming = resumeStoppedSession(session);
    hideStoppedSession();
    finish({ error: 'late' });
    await resuming;
    expect(byId('stopped-session').hidden).toBe(true);
  });
});

describe('loadEarlierMessages', () => {
  async function shown(earlier = 25) {
    api.readSessionEnd.mockResolvedValue({ entries: [{ id: 'e1' }], before: 5, earlier });
    await showStoppedSession(stopped());
    m.renderEntries.mockClear();
  }

  test('puts the earlier entries above the ones shown, and keeps the place on screen', async () => {
    await shown();
    const body = byId('jsonlViewerBody');
    // Each entry is 100 px tall, drawn as the viewer draws them: all again.
    const draw = (entries: readonly unknown[]) => {
      body.replaceChildren(...entries.map(() => document.createElement('p')));
      for (const [i, entry] of [...body.children].entries()) entry.getBoundingClientRect = () => new DOMRect(0, i * 100 - body.scrollTop, 300, 100);
    };
    draw([1]);
    m.renderEntries.mockImplementationOnce(draw);
    body.scrollTop = 20;
    await loadEarlierMessages(10);
    expect(api.readSessionBefore).toHaveBeenCalledWith('s1', 5, 10);
    expect(m.renderEntries).toHaveBeenCalledWith([{ id: 'e0' }, { id: 'e1' }]);
    expect(body.scrollTop).toBe(120);
    expect(text('stopped-error')).toBe('');
  });

  test('says an error in the panel, whether it was answered or thrown', async () => {
    await shown();
    api.readSessionBefore.mockResolvedValueOnce({ error: 'gone' });
    await loadEarlierMessages(10);
    expect(text('stopped-error')).toBe('gone');
    api.readSessionBefore.mockRejectedValueOnce(new Error('no answer'));
    await loadEarlierMessages(10);
    expect(text('stopped-error')).toBe('no answer');
    expect(m.renderEntries).not.toHaveBeenCalled();
  });

  test('does nothing with no view, nothing before, or a load already running', async () => {
    await loadEarlierMessages(10);
    await shown(0);
    await loadEarlierMessages(10);
    expect(api.readSessionBefore).not.toHaveBeenCalled();
    await shown();
    let finish: (value: SessionReadAnswer) => void = () => {};
    api.readSessionBefore.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    const first = loadEarlierMessages(10);
    await loadEarlierMessages(10);
    expect(api.readSessionBefore).toHaveBeenCalledTimes(1);
    finish({ entries: [], before: 0, earlier: 0 });
    await first;
  });

  test('an answer for a view that is no longer current is dropped', async () => {
    await shown();
    m.current = false;
    await loadEarlierMessages(10);
    expect(m.renderEntries).not.toHaveBeenCalled();
    expect(text('stopped-error')).toBe('');
  });

  test('with no search to refresh it still draws', async () => {
    await shown();
    m.search = null;
    await loadEarlierMessages(10);
    expect(m.renderEntries).toHaveBeenCalledOnce();
  });
});
