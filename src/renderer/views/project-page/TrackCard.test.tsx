// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// TrackCard.tsx: a track's card of the project's Overview (its heading, its session rows, "+ N more", its archived sessions), drawn by
// React in the page's tree or by itself, and the functions that tell what a card shows.
import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { first, must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    call: spyBag('archivedSessionsOf', 'buildSessionRow', 'groupState', 'launchFromTrack', 'saveProjectsUi', 'sessionEventTime', 'sessionState', 'showContextMenu', 'stateDot', 'trackColors', 'trackMenuItems'),
    state: spyBag('visibleSessionCount'),
    own: spyBag('buildTrackCard', 'cardSessionKey', 'refreshProjectViews', 'sessionsOfTrack', 'showTrackInDrawer'),
  };
});
const mocks = vi.hoisted(() => ({ ui: { doneCardsOpen: {}, archivedOpen: {} } }));

vi.mock('./shell-page', () => ({ call: bags.call, state: bags.state }));
vi.mock('./shell-calls', () => ({ own: bags.own }));
vi.mock('./shell-state', () => ({ ui: () => mocks.ui }));
vi.mock('../../theme/react', () => ({ usePainter: () => ({ style: (style: object) => style }) }));
vi.mock('../projects/helpers', () => ({
  isPathInside: (path: string, root: string) => path === root || path.startsWith(root + '/'),
  pathBasename: (path: string) => path.split('/').pop() ?? '',
}));
vi.mock('../projects/list-env', () => ({
  sessionRowViews: () => ({
    SessionRow: ({ session, className }: { session: { sessionId: string }; className: string }) => <div className={className} data-sid={session.sessionId} />,
  }),
}));

import { TrackCard, TrackCards, buildCardSessionRow, buildTrackCard, cardSessionKey, redrawTrackCard, sessionsOfTrack } from './TrackCard';
import { sessionsLater } from '../../state/session-later';
import type { ShellProject, ShellSession, ShellTrack } from './shell-state';
import { partly } from '../../../../testing/stand-in';

const { call, state, own } = bags;
const session = (sessionId: string, extra: Record<string, unknown> = {}): ShellSession => ({ sessionId, time: 0, ...extra });
const track = (id: string, extra: Record<string, unknown> = {}): ShellTrack => ({ id, name: `Track ${id}`, sessions: [], ...extra });
let project: ShellProject;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.ui.doneCardsOpen = {};
  mocks.ui.archivedOpen = {};
  project = partly<ShellProject>({ id: 'p1', root: '/demo/p', sessions: [session('g1')], tracks: [track('t1')] });
  state.visibleSessionCount.mockReturnValue(2);
  call.sessionState.mockImplementation((s: { sessionId: string }) => `state-${s.sessionId}`);
  call.sessionEventTime.mockImplementation((s: { time: number }) => s.time);
  call.stateDot.mockReturnValue('<i class="dot"></i>');
  call.groupState.mockReturnValue('idle');
  call.trackColors.mockReturnValue({ fg: 'red', bg: 'pink' });
  call.archivedSessionsOf.mockReturnValue([]);
  call.trackMenuItems.mockReturnValue([{ label: 'Rename' }]);
  own.sessionsOfTrack.mockImplementation(sessionsOfTrack);
  own.cardSessionKey.mockImplementation(cardSessionKey);
});

describe('what a card shows', () => {
  test('cardSessionKey names the sessions and their states', () => {
    expect(cardSessionKey([session('a'), session('b')])).toBe('a:state-a|b:state-b');
    expect(cardSessionKey([])).toBe('');
  });

  test('sessionsOfTrack is the live sessions of the track, the most recent first and those set aside last, or of the project for General', () => {
    project.sessions = [session('g1', { time: 1 }), session('g2', { time: 9 }), session('g3', { archived: true, time: 5 })];
    project.tracks = [track('t1', { sessions: [session('a', { time: 1 }), session('b', { time: 2 })] })];
    expect(sessionsOfTrack(project, 'general').map((s) => s.sessionId)).toEqual(['g2', 'g1']);
    expect(sessionsOfTrack(project, '').map((s) => s.sessionId)).toEqual(['g2', 'g1']);
    expect(sessionsOfTrack(project, 't1').map((s) => s.sessionId)).toEqual(['b', 'a']);
    expect(sessionsOfTrack(project, 'gone')).toEqual([]);
    sessionsLater.set({ isOn: true, bySession: { g2: { until: '2027-01-05T09:00:00.000Z', note: '' } } });
    expect(sessionsOfTrack(project, 'general').map((s) => s.sessionId)).toEqual(['g1', 'g2']);
    sessionsLater.set({ isOn: false, bySession: {} });
  });

  test('buildCardSessionRow asks for a row without the track, with the hover preview', () => {
    const row = document.createElement('div');
    call.buildSessionRow.mockReturnValue(row);
    const s = session('a');
    expect(buildCardSessionRow(project, s)).toBe(row);
    expect(call.buildSessionRow).toHaveBeenCalledWith(project, s, { showTrack: false, className: 'pane-session tcard-session', hoverPreview: true });
  });
});

describe('the card of General', () => {
  test('has its name, says what it is, and lists the sessions outside every track', () => {
    const { container } = render(<TrackCard project={project} track={null} />);
    const card = first(container, '.tcard');
    expect(card.className).toBe('tcard tcard--general');
    expect(card.dataset).toMatchObject({ trackKey: 'general', projectId: 'p1', sessionKey: 'g1:state-g1' });
    expect(first(card, '.tcard-name').textContent).toBe('General');
    expect(first(card, '.tcard-meta').textContent).toBe('sessions not in a track');
    expect(card.querySelector('.tcard-more')).toBeNull();
    expect(card.querySelectorAll('.tcard-session')).toHaveLength(1);
    expect(call.trackColors).toHaveBeenCalledWith(project, null);
  });

  test('says there is nothing when there are no sessions, and starts a session from its button', () => {
    project.sessions = [];
    const { container } = render(<TrackCard project={project} track={null} />);
    expect(first(container, '.tcard-empty').textContent).toBe('Nothing here. Sessions started from the header land here.');
    const button = first(container, '.tcard-new');
    act(() => {
      button.click();
    });
    expect(call.launchFromTrack).toHaveBeenCalledWith(project, null, button);
  });
});

describe('the card of a track', () => {
  const live = (...extra: ShellSession[]): ShellTrack => track('t1', { sessions: extra });

  test('has its name, where it works and its CLI', () => {
    project.tracks = [{ ...live(session('a')), cli: 'claude', cwd: '/demo/p/sub/dir' }];
    const { container } = render(<TrackCards project={project} />);
    const card = first(container, '[data-track-key="t1"]');
    expect(first(card, '.tcard-name').textContent).toBe('Track t1');
    expect(first(card, '.tcard-meta').textContent).toBe('sub/dir');
    expect(card.querySelector('.ws-chip--cli')).not.toBeNull();
  });

  test.each([
    ['a folder outside the project', { cwd: '/elsewhere/repo' }, {}, 'repo'],
    ['the project folder', { cwd: '/demo/p' }, {}, 'project folder'],
    ['no folder, and a default one of the project', {}, { defaultCwd: '/demo/p/default' }, 'default'],
    ['no folder at all', {}, {}, 'project folder'],
  ])('works in %s', (_name, trackExtra, projectExtra, label) => {
    Object.assign(project, projectExtra);
    project.tracks = [live(session('a'))];
    Object.assign(must(project.tracks[0]), trackExtra);
    const { container } = render(<TrackCards project={project} />);
    expect(first(first(container, '[data-track-key="t1"]'), '.tcard-meta').textContent).toBe(label);
  });

  test('says it has no sessions yet', () => {
    project.tracks = [live()];
    const { container } = render(<TrackCard project={project} track={must(project.tracks[0])} />);
    expect(first(container, '.tcard-empty').textContent).toBe('No sessions yet.');
  });

  test('lists as many sessions as the page shows and opens the rest in the drawer', () => {
    project.tracks = [live(session('a', { time: 3 }), session('b', { time: 2 }), session('c', { time: 1 }))];
    const { container } = render(<TrackCard project={project} track={must(project.tracks[0])} />);
    expect([...container.querySelectorAll<HTMLElement>('.tcard-session')].map((row) => row.dataset.sid)).toEqual(['a', 'b']);
    act(() => {
      first(container, '.tcard-more-sessions').click();
    });
    expect(first(container, '.tcard-more-sessions').textContent).toBe('+ 1 more');
    expect(own.showTrackInDrawer).toHaveBeenCalledWith(project, 't1');
  });

  test('starts a session in the track, and opens the track menu under its button', () => {
    project.tracks = [live(session('a'))];
    const target = must(project.tracks[0]);
    const { container } = render(<TrackCard project={project} track={target} />);
    act(() => {
      first(container, '.tcard-new').click();
    });
    expect(call.launchFromTrack).toHaveBeenCalledWith(project, target, first(container, '.tcard-new'));
    const button = first(container, '.tcard-more');
    act(() => {
      button.click();
    });
    expect(call.trackMenuItems).toHaveBeenCalledWith(project, target);
    expect(call.showContextMenu).toHaveBeenCalledWith([{ label: 'Rename' }], { anchor: button });
  });

  test('opens the track menu where the right button was pressed', () => {
    project.tracks = [live(session('a'))];
    const { container } = render(<TrackCard project={project} track={must(project.tracks[0])} />);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 12, clientY: 34 });
    act(() => {
      first(container, '.tcard').dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(call.showContextMenu).toHaveBeenCalledWith([{ label: 'Rename' }], { x: 12, y: 34 });
  });

  test('the archived sessions are closed until asked for, then listed, then closed again', () => {
    project.tracks = [live(session('a'))];
    call.archivedSessionsOf.mockReturnValue([session('x', { archived: true }), session('y', { archived: true })]);
    const { container } = render(<TrackCard project={project} track={must(project.tracks[0])} />);
    const button = first(container, '.tcard-archived');
    expect(button.textContent).toBe('2 archived');
    expect(container.querySelector('.tcard-archived-list')).toBeNull();
    act(() => {
      button.click();
    });
    expect(mocks.ui.archivedOpen).toEqual({ 'card:p1:t1': true });
    expect(call.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(own.refreshProjectViews).toHaveBeenCalledTimes(1);
    act(() => {
      redrawTrackCard(first(container, '.tcard'));
    });
    expect(container.querySelectorAll('.tcard-archived-list .pane-session--archived')).toHaveLength(2);
    expect(first(container, '.tcard-archived').classList.contains('open')).toBe(true);
    act(() => {
      first(container, '.tcard-archived').click();
    });
    expect(mocks.ui.archivedOpen).toEqual({});
  });
});

describe('a track that is done', () => {
  function done(...sessions: ShellSession[]): ShellTrack {
    const target = track('t9', { status: 'done', sessions });
    project.tracks = [target];
    return target;
  }

  test('is only its heading, with the number of its sessions', () => {
    const { container, rerender } = render(<TrackCard project={project} track={done(session('a'))} />);
    expect(first(container, '.tcard').className).toBe('tcard tcard--done tcard--collapsed');
    expect(first(container, '.project-done-chip').textContent).toBe('done');
    expect(first(container, '.tcard-chevron')).not.toBeNull();
    expect([...container.querySelectorAll('.tcard-meta')].at(1)?.textContent).toBe('1 session');
    expect(container.querySelector('.tcard-session')).toBeNull();
    rerender(<TrackCard project={project} track={done(session('a'), session('b'))} />);
    expect([...container.querySelectorAll('.tcard-meta')].at(1)?.textContent).toBe('2 sessions');
  });

  test('a done track with no sessions shows no count', () => {
    const { container } = render(<TrackCard project={project} track={done()} />);
    expect(container.querySelectorAll('.tcard-meta')).toHaveLength(1);
  });

  test('opens and closes when its heading is pressed, but not when one of its buttons is', () => {
    const { container } = render(<TrackCard project={project} track={done(session('a'))} />);
    act(() => {
      first(container, '.tcard-new').click();
    });
    expect(mocks.ui.doneCardsOpen).toEqual({});
    act(() => {
      first(container, '.tcard-h').click();
    });
    expect(mocks.ui.doneCardsOpen).toEqual({ 'p1:t9': true });
    expect(first(container, '.tcard').className).toBe('tcard tcard--done');
    expect(container.querySelectorAll('.tcard-session')).toHaveLength(1);
    act(() => {
      first(container, '.tcard-h').click();
    });
    expect(mocks.ui.doneCardsOpen).toEqual({});
    expect(first(container, '.tcard').className).toContain('tcard--collapsed');
  });
});

describe('TrackCards and redrawTrackCard', () => {
  test('draws General first, then the live tracks, then the finished ones', () => {
    project.tracks = [track('d', { status: 'done' }), track('a'), track('b')];
    const { container } = render(<TrackCards project={project} />);
    expect([...container.querySelectorAll<HTMLElement>('.tcard')].map((card) => card.dataset.trackKey)).toEqual(['general', 'a', 'b', 'd']);
  });

  test('a project with no tracks list has only the card of General', () => {
    delete (project as { tracks?: unknown }).tracks;
    const { container } = render(<TrackCards project={project} />);
    expect(container.querySelectorAll('.tcard')).toHaveLength(1);
  });

  test('a card of the tree is drawn again in place, and one that is not, or is gone, is not', () => {
    const { container, unmount } = render(<TrackCards project={project} />);
    const card = first(container, '[data-track-key="general"]');
    expect(card.dataset.sessionKey).toBe('g1:state-g1');
    project.sessions = [session('g1'), session('g2')];
    expect(redrawTrackCard(card)).toBe(true);
    expect(card.dataset.sessionKey).toBe('g1:state-g1|g2:state-g2');
    expect(redrawTrackCard(document.createElement('div'))).toBe(false);
    unmount();
    expect(redrawTrackCard(card)).toBe(false);
  });

  test('a card drawn again with the project as it is now shows it until the page gives it another', () => {
    const { container, rerender } = render(<TrackCard project={project} track={null} />);
    const card = first(container, '.tcard');
    const given = (id: string): ShellProject => ({ ...project, sessions: [session(id)] });
    act(() => {
      redrawTrackCard(card, { project: given('now'), track: null });
    });
    expect(card.dataset.sessionKey).toBe('now:state-now');
    // The page drawn again around it, still with the project it had.
    rerender(<TrackCard project={project} track={null} />);
    expect(card.dataset.sessionKey).toBe('now:state-now');
    act(() => {
      redrawTrackCard(card);
    });
    expect(card.dataset.sessionKey).toBe('now:state-now');
    rerender(<TrackCard project={given('read')} track={null} />);
    expect(card.dataset.sessionKey).toBe('read:state-read');
  });
});

describe('buildTrackCard', () => {
  test('is a card of its own, with its data and its sessions, and a menu on the right button', () => {
    project.tracks = [track('t1', { sessions: [session('a')] })];
    const target = must(project.tracks[0]);
    const card = buildTrackCard(project, target);
    expect(card.className).toBe('tcard');
    expect(card.dataset).toMatchObject({ trackKey: 't1', projectId: 'p1', sessionKey: 'a:state-a' });
    expect(card.querySelectorAll('.tcard-session')).toHaveLength(1);
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 6 });
    card.dispatchEvent(event);
    expect(call.showContextMenu).toHaveBeenCalledWith([{ label: 'Rename' }], { x: 5, y: 6 });
  });

  test('the card of General has no menu of its own', () => {
    const card = buildTrackCard(project, null);
    expect(card.className).toBe('tcard tcard--general');
    expect(card.oncontextmenu).toBeNull();
  });

  test('a done card is replaced by a new one when it is opened, and its archived list draws the page again', () => {
    const target = track('t9', { status: 'done', sessions: [session('a')] });
    project.tracks = [target];
    const host = document.createElement('div');
    const card = buildTrackCard(project, target);
    host.append(card);
    const fresh = document.createElement('div');
    own.buildTrackCard.mockReturnValue(fresh);
    act(() => {
      first(card, '.tcard-h').click();
    });
    expect(mocks.ui.doneCardsOpen).toEqual({ 'p1:t9': true });
    expect(own.buildTrackCard).toHaveBeenCalledWith(project, target);
    expect(host.firstChild).toBe(fresh);
  });

  test('a card with archived sessions draws the page again when they are opened', () => {
    call.archivedSessionsOf.mockReturnValue([session('x', { archived: true })]);
    const target = track('t1', { sessions: [session('a')] });
    project.tracks = [target];
    const card = buildTrackCard(project, target);
    act(() => {
      first(card, '.tcard-archived').click();
    });
    expect(own.refreshProjectViews).toHaveBeenCalledTimes(1);
    expect(mocks.ui.archivedOpen).toEqual({ 'card:p1:t1': true });
  });
});
