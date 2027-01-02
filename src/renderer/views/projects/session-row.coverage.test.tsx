// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session row and the "Archived" section (session-row.tsx), built over stand-ins for what they read from the page:
// what a row shows for each state of its session, what its buttons ask of the other scripts, how it follows a change of the
// sessions' states, and how the section opens and closes.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { HelpersEnv } from './env';
import type { HoverPreview } from './hover-preview';
import type { SessionLaunches } from './session-launches';
import { bumpSessionRowStatus } from '../../state/session-status';
import { createSessionRowViews, isReactOwned, keepStarColor } from './session-row';
import { setSessionAwaiting } from '../../state/session-awaiting';
import { setSessionContext } from '../../state/session-context';
import type { RowHelpers } from './session-row';
import type { PProject, PSession } from './types';
import { first } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { LaunchIndex } from './types';

const session = (extra: Partial<PSession> = {}): PSession => ({ sessionId: 's1', name: 'Fix it', runtime: 'claude', modified: new Date(Date.UTC(2026, 0, 5, 10, 0)).toISOString(), ...extra });
const project = (extra: Record<string, unknown> = {}): PProject => partly<PProject>({ id: 'p1', name: 'P', tracks: [], sessions: [], ...extra });

function setup(envExtra: Record<string, unknown> = {}) {
  const sessionMap = new Map<string, PSession>();
  const memory = document.createElement('span');
  const base = {
    sessionMap,
    activeSessionId: unchecked<string | null>(null),
    attentionSessions: unchecked<Set<string> | undefined>(new Set<string>()),
    responseReadySessions: unchecked<Set<string> | undefined>(new Set<string>()),
    sessionBusyState: unchecked<Map<string, boolean> | undefined>(new Map<string, boolean>()),
    sessionSubagentState: unchecked<Map<string, boolean> | undefined>(new Map<string, boolean>()),
    projectsUi: { archivedOpen: partly<Record<string, boolean>>({}) },
    PICONS: new Proxy({}, { get: (_t, name) => () => `<svg data-icon="${String(name)}"></svg>` }),
    isSessionRunning: vi.fn<(id: string) => boolean>(() => false),
    isDismissibleSession: vi.fn<(id: string) => boolean>(() => false),
    dismissSession: vi.fn(),
    forkSessionInPlace: vi.fn(),
    toggleSessionStar: vi.fn(),
    sessionStarColor: vi.fn(() => '#ffcc00'),
    starIconSvg: vi.fn((filled: boolean) => `<svg data-star="${filled}"></svg>`),
    sessionMemoryElement: vi.fn(() => memory),
    paintSessionMemory: vi.fn<(el: HTMLElement) => void>(),
    sessionEventTime: vi.fn(() => Date.UTC(2026, 0, 6, 9, 0)),
    scheduleChipHtml: vi.fn(() => '<span class="sched-chip">Nightly</span>'),
    selectSession: vi.fn(),
    showContextMenu: vi.fn(),
    sessionMenuItems: vi.fn(() => [{ label: 'Open' }]),
    refreshProjectViews: vi.fn(),
  };
  // A page without something has it undefined: a test overrides it by name.
  const env = Object.assign(base, envExtra);
  const helpers = {
    sessionActivity: vi.fn<RowHelpers['sessionActivity']>(() => ''),
    trackTagHtml: vi.fn<RowHelpers['trackTagHtml']>(() => '<span class="track-tag">Track</span>'),
    cliLabel: vi.fn(() => 'Claude'),
    cliIcon: vi.fn(() => '<svg data-cli="x"></svg>'),
    sessionTitle: vi.fn((s: PSession) => String(s.name)),
    toggleArchiveSession: vi.fn(() => Promise.resolve()),
    saveProjectsUi: vi.fn(),
  } satisfies RowHelpers;
  const launches = partly<SessionLaunches>({ launchChipHtml: vi.fn(() => '<span class="launch-chip">by x</span>'), currentLaunchIndex: vi.fn(() => partly<LaunchIndex>({})) });
  const hover = { hideSessionHoverPreview: vi.fn(), enterSessionRow: vi.fn() };
  const views = createSessionRowViews(unchecked<HelpersEnv>(env), helpers, launches, unchecked<HoverPreview>(hover));
  return { env, helpers, launches, hover, views, memory, sessionMap };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('what a row shows', () => {
  test('the context of the session ends the meta line, and only while it is known', () => {
    const s = setup();
    const { container } = render(<s.views.SessionRow project={project()} session={session()} />);
    expect(container.querySelector('.context-meter')).toBeNull();
    act(() => setSessionContext(session().sessionId, { tokens: 3000, window: null }));
    expect(container.querySelector('.pane-meta')?.lastElementChild?.textContent).toBe('3k ctx');
    act(() => setSessionContext(session().sessionId, null));
    expect(container.querySelector('.context-meter')).toBeNull();
  });

  test('a plain row: title, its state in a word, track tag, launch chip, CLI mark, date, no message count', () => {
    const s = setup();
    const { container } = render(<s.views.SessionRow project={project()} session={session()} />);
    const row = first(container, '[data-session-id="s1"]');
    expect(row.className).toBe('pane-session has-fork');
    expect(row.querySelector('.pane-title')?.textContent).toBe('Fix it');
    expect(row.querySelector('.pane-facts')?.firstElementChild?.className).toBe('row-state is-stopped');
    expect(row.querySelector('.row-state')?.textContent).toBe('Closed');
    expect(row.querySelector('.pane-facts .track-tag')).not.toBeNull();
    expect(row.querySelector('.pane-facts .launch-chip')).not.toBeNull();
    expect(row.querySelector('.pane-cli-icon')?.className).toBe('pane-cli-icon');
    expect(row.querySelector('.pane-cli-icon')?.getAttribute('title')).toBe('Claude');
    expect(row.querySelector('.pane-meta')?.textContent).toContain('Jan 5');
    expect(row.querySelector('.pane-sep')).toBeNull();
    expect(row.querySelector('.pane-pin')?.getAttribute('aria-pressed')).toBe('false');
    expect(row.querySelector('.pane-pin')?.getAttribute('title')).toBe('Pin session');
    expect(row.querySelector('.pane-row-archive')?.getAttribute('title')).toBe('Archive');
    expect(row.querySelector('.pane-row-fork')).not.toBeNull();
  });

  test('the state classes of the shell, here, running and attention', () => {
    const s = setup({ activeSessionId: 's1' });
    s.env.attentionSessions?.add('s1');
    s.env.responseReadySessions?.add('s1');
    s.env.sessionBusyState?.set('s1', true);
    s.env.sessionSubagentState?.set('s1', true);
    setSessionAwaiting('s1', { since: 1, until: 2, for: [] }, null);
    s.env.isSessionRunning.mockReturnValue(true);
    s.helpers.sessionActivity.mockReturnValue('running');
    const running = render(<s.views.SessionRow project={project()} session={session()} className="mine" extraClass="extra" />).container;
    expect(first(running, ':scope > *').className).toBe('mine here running needs-attention response-ready cli-busy subagent-busy session-awaiting has-fork extra');
    setSessionAwaiting('s1', null, null);
    expect(running.querySelector('.row-state')?.className).toBe('row-state is-working');

    s.helpers.sessionActivity.mockReturnValue('attention');
    const attention = render(<s.views.SessionRow project={project()} session={session()} />).container;
    expect(attention.querySelector('.row-state')?.className).toBe('row-state is-attention');
  });

  test("the state is of the page's record of the session, or of the row's own when the page has none", () => {
    const s = setup();
    const own = session();
    render(<s.views.SessionRow project={project()} session={own} />);
    expect(s.helpers.sessionActivity).toHaveBeenLastCalledWith(own);
    const kept = session();
    s.sessionMap.set('s1', kept);
    render(<s.views.SessionRow project={project()} session={own} />);
    expect(s.helpers.sessionActivity.mock.lastCall?.[0]).toBe(kept);
  });

  test('the row of a session an agent does shows the agent on its second line', () => {
    const s = setup();
    const { container } = render(<s.views.SessionRow project={project()} session={session({ agentId: 'rev', agentName: 'Reviewer' })} />);
    expect(container.querySelector('.pane-facts')?.innerHTML).toContain('Reviewer');
  });

  test('a row of a page without the shell state has none of its classes', () => {
    const s = setup({ attentionSessions: undefined, responseReadySessions: undefined, sessionBusyState: undefined, sessionSubagentState: undefined });
    const { container } = render(<s.views.SessionRow project={project()} session={session()} />);
    expect(first(container, ':scope > *').className).toBe('pane-session has-fork');
  });

  test('the track of the session: its tag, or Formerly after a deleted track, or nothing without showTrack', () => {
    const s = setup();
    render(<s.views.SessionRow project={project({ tracks: undefined })} session={session({ trackId: 't1' })} />);
    expect(s.helpers.trackTagHtml).toHaveBeenLastCalledWith(expect.anything(), undefined);
    const withTrack = project({ tracks: [{ id: 't1', name: 'T' }] });
    render(<s.views.SessionRow project={withTrack} session={session({ trackId: 't1' })} />);
    expect(s.helpers.trackTagHtml).toHaveBeenLastCalledWith(withTrack, { id: 't1', name: 'T' });

    const former = render(<s.views.SessionRow project={project()} session={session({ formerTrackName: 'Old <b>' })} />).container;
    expect(former.querySelector('.pane-tag')?.textContent).toBe('Formerly: Old <b>');

    s.helpers.trackTagHtml.mockClear();
    render(<s.views.SessionRow project={project()} session={session({ trackId: 'gone' })} showTrack={false} />);
    expect(s.helpers.trackTagHtml).not.toHaveBeenCalled();
  });

  test('a scheduled session shows its chip, when the page can draw it', () => {
    const s = setup();
    const chip = render(<s.views.SessionRow project={project()} session={session({ scheduleId: 'sc1' })} />).container;
    expect(chip.querySelector('.sched-chip')?.textContent).toBe('Nightly');
    const without = setup({ scheduleChipHtml: undefined });
    const plain = render(<without.views.SessionRow project={project()} session={session({ scheduleId: 'sc1' })} />).container;
    expect(plain.querySelector('.sched-chip')).toBeNull();
  });

  test('the mark of the CLI holds whatever the session says its CLI is, and makes no attribute of it', () => {
    const s = setup();
    s.helpers.cliLabel.mockReturnValue('My "CLI"');
    const { container } = render(<s.views.SessionRow project={project()} session={session({ runtime: 'x" data-planted="1' })} />);
    const mark = container.querySelector('.pane-cli-icon');
    expect(mark?.getAttributeNames()).toEqual(['class', 'title']);
    expect(mark?.getAttribute('title')).toBe('My "CLI"');
  });

  test('another CLI, a terminal, the message count and the time of its first event', () => {
    const s = setup();
    const unstarted = session({ runtime: 'codex', messageCount: 7 });
    delete unstarted.modified;
    const codex = render(<s.views.SessionRow project={project()} session={unstarted} />).container;
    expect(codex.querySelector('.pane-cli-icon')?.className).toBe('pane-cli-icon is-codex');
    expect(codex.querySelector('.pane-sep')).not.toBeNull();
    expect(codex.textContent).toContain('7 msgs');
    expect(s.env.sessionEventTime).toHaveBeenCalled();

    const terminal = render(<s.views.SessionRow project={project()} session={session({ type: 'terminal', runtime: 'codex' })} />).container;
    expect(terminal.querySelector('.pane-cli-icon')?.className).toBe('pane-cli-icon is-terminal');
    expect(terminal.querySelector('.pane-row-archive')).toBeNull();
    expect(terminal.querySelector('.pane-row-fork')).toBeNull();
  });

  test('with the counter turned off, a sidebar row has no message count and a track card keeps it', () => {
    const s = setup({ hideSidebarMessageCount: true });
    const counted = session({ messageCount: 7 });
    const drawer = render(<s.views.SessionRow project={project()} session={counted} />).container;
    expect(drawer.textContent).not.toContain('msgs');
    const card = render(<s.views.SessionRow project={project()} session={counted} className="pane-session tcard-session" />).container;
    expect(card.textContent).toContain('7 msgs');
  });

  test('an archived session offers Unarchive, a starred one Unstar in its colour, a session with memory has-ram', () => {
    const s = setup();
    s.env.paintSessionMemory.mockImplementation((el: HTMLElement) => {
      el.parentElement?.classList.add('has-ram');
      el.textContent = '120 MB';
    });
    const { container } = render(<s.views.SessionRow project={project()} session={session({ archived: 1, starred: 1 })} />);
    const row = first(container, ':scope > *');
    expect(row.querySelector('.pane-row-archive')?.getAttribute('title')).toBe('Unarchive');
    const pin = first(row, '.pane-pin');
    expect(pin.className).toBe('pane-pin pinned');
    expect(pin.getAttribute('title')).toBe('Unpin session');
    expect(pin.getAttribute('aria-pressed')).toBe('true');
    expect(pin.style.color).not.toBe('');
    expect(row.textContent).toContain('120 MB');
    expect(row.className).toContain('has-ram');
  });

  test('a star painted since on the row keeps its colour', () => {
    const s = setup();
    const { container, rerender } = render(<s.views.SessionRow project={project()} session={session({ starred: 1 })} />);
    const pin = first(container, '.pane-pin');
    keepStarColor(pin, '#00ff00');
    rerender(<s.views.SessionRow project={project()} session={session({ starred: 1 })} />);
    expect(pin.style.color).toBe('rgb(0, 255, 0)');
  });

  test('a session that never started is dismissed, not archived', () => {
    const s = setup();
    s.env.isDismissibleSession.mockReturnValue(true);
    const { container } = render(<s.views.SessionRow project={project()} session={session({ type: 'terminal' })} />);
    expect(container.querySelector('.pane-row-archive')?.getAttribute('title')).toBe('Dismiss');
    expect(container.querySelector('.pane-row-archive svg')?.getAttribute('data-icon')).toBe('x');
    expect(container.querySelector('.pane-row-fork')).toBeNull();
    const noDismiss = setup({ isDismissibleSession: undefined });
    const plain = render(<noDismiss.views.SessionRow project={project()} session={session()} />).container;
    expect(plain.querySelector('.pane-row-archive')?.getAttribute('title')).toBe('Archive');
  });

  test('a search result has no archive button', () => {
    const s = setup();
    const { container } = render(<s.views.SessionRow project={project()} session={session()} noArchive />);
    expect(container.querySelector('.pane-row-archive')).toBeNull();
  });
});

describe('what a row asks of the page', () => {
  test('a click opens the session, a right click its menu', () => {
    const s = setup();
    const target = session();
    const { container } = render(<s.views.SessionRow project={project()} session={target} hoverPreview />);
    const row = first(container, ':scope > *');
    fireEvent.click(row);
    expect(s.hover.hideSessionHoverPreview).toHaveBeenCalledWith('s1');
    expect(s.env.selectSession).toHaveBeenCalledWith(target);
    fireEvent.contextMenu(row, { clientX: 5, clientY: 9 });
    expect(s.env.showContextMenu).toHaveBeenCalledWith([{ label: 'Open' }], { x: 5, y: 9 });
    expect(s.hover.hideSessionHoverPreview).toHaveBeenCalledTimes(2);
  });

  test('without the hover preview a click and a right click leave the preview alone', () => {
    const s = setup();
    const { container } = render(<s.views.SessionRow project={project()} session={session()} />);
    const row = first(container, ':scope > *');
    fireEvent.click(row);
    fireEvent.contextMenu(row);
    fireEvent.mouseEnter(row);
    fireEvent.mouseLeave(row);
    expect(s.hover.hideSessionHoverPreview).not.toHaveBeenCalled();
    expect(s.hover.enterSessionRow).not.toHaveBeenCalled();
  });

  test('the pointer on a row shows the hover preview, off it hides it', () => {
    const s = setup();
    const target = session();
    const { container } = render(<s.views.SessionRow project={project()} session={target} hoverPreview />);
    const row = first(container, ':scope > *');
    fireEvent.mouseEnter(row);
    expect(s.hover.enterSessionRow).toHaveBeenCalledWith(row, target);
    fireEvent.mouseLeave(row);
    expect(s.hover.hideSessionHoverPreview).toHaveBeenCalledWith('s1');
  });

  test('archive archives, dismiss dismisses, and neither selects the row', () => {
    const s = setup();
    const target = session();
    const one = render(<s.views.SessionRow project={project()} session={target} />).container;
    fireEvent.click(first(one, '.pane-row-archive'));
    expect(s.helpers.toggleArchiveSession).toHaveBeenCalledWith(target);
    expect(s.env.selectSession).not.toHaveBeenCalled();

    s.env.isDismissibleSession.mockReturnValue(true);
    const second = render(<s.views.SessionRow project={project()} session={target} />).container;
    fireEvent.click(first(second, '.pane-row-archive'));
    expect(s.env.dismissSession).toHaveBeenCalledWith('s1');
  });

  test('fork and star hide the hover preview first when the row has one', () => {
    const s = setup();
    const target = session();
    const withHover = render(<s.views.SessionRow project={project()} session={target} hoverPreview />).container;
    fireEvent.click(first(withHover, '.pane-row-fork'));
    fireEvent.click(first(withHover, '.pane-pin'));
    expect(s.hover.hideSessionHoverPreview).toHaveBeenCalledTimes(2);
    expect(s.env.forkSessionInPlace).toHaveBeenCalledWith(target);
    expect(s.env.toggleSessionStar).toHaveBeenCalledWith(target);

    s.hover.hideSessionHoverPreview.mockClear();
    const without = render(<s.views.SessionRow project={project()} session={target} />).container;
    fireEvent.click(first(without, '.pane-row-fork'));
    fireEvent.click(first(without, '.pane-pin'));
    expect(s.hover.hideSessionHoverPreview).not.toHaveBeenCalled();
  });
});

describe("a row that follows the sessions' states", () => {
  test('a row of a React tree draws its state again when the sessions change', () => {
    const s = setup();
    s.helpers.sessionActivity.mockReturnValue('idle');
    const { container } = render(<s.views.SessionRow project={project()} session={session()} />);
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-idle');
    expect(container.querySelector('.row-state')?.textContent).toBe('Open');
    s.helpers.sessionActivity.mockReturnValue('running');
    act(() => {
      bumpSessionRowStatus();
    });
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-working');
  });

  test('with statusPatch only the state and the star follow, the rest stays as drawn', () => {
    const s = setup();
    const target = session({ name: 'First title' });
    s.sessionMap.set('s1', target);
    const props = { project: project(), session: target, statusPatch: true as const };
    const { container } = render(<s.views.SessionRow {...props} />);
    expect(container.querySelector('.pane-pin')?.getAttribute('aria-pressed')).toBe('false');

    s.helpers.sessionTitle.mockReturnValue('Changed elsewhere');
    s.helpers.sessionActivity.mockReturnValue('attention');
    target.starred = 1;
    act(() => {
      bumpSessionRowStatus();
    });
    expect(container.querySelector('.pane-title')?.textContent).toBe('First title');
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-attention');
    expect(container.querySelector('.pane-pin')?.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.pane-pin')?.getAttribute('title')).toBe('Unpin session');

    // Nothing changed: the same model again.
    act(() => {
      bumpSessionRowStatus();
    });
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-attention');

    // The star taken off again, the session at work.
    target.starred = 0;
    s.helpers.sessionActivity.mockReturnValue('running');
    act(() => {
      bumpSessionRowStatus();
    });
    expect(container.querySelector('.pane-pin')?.getAttribute('aria-pressed')).toBe('false');
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-working');
  });

  test('with statusPatch a session the shell no longer knows keeps its row, and its state still follows', () => {
    const s = setup();
    const props = { project: project(), session: session(), statusPatch: true as const };
    const { container } = render(<s.views.SessionRow {...props} />);
    s.helpers.sessionActivity.mockReturnValue('running');
    act(() => {
      bumpSessionRowStatus();
    });
    expect(container.querySelector('.row-state')?.className).toBe('row-state is-working');
  });

  test('with statusPatch a new props object builds the row again', () => {
    const s = setup();
    const { container, rerender } = render(<s.views.SessionRow project={project()} session={session({ name: 'One' })} statusPatch />);
    s.helpers.sessionTitle.mockReturnValue('Two');
    rerender(<s.views.SessionRow project={project()} session={session({ name: 'Two' })} statusPatch />);
    expect(container.querySelector('.pane-title')?.textContent).toBe('Two');
  });

  test('isReactOwned tells a rendered element from one built by hand', () => {
    const s = setup();
    const { container } = render(<s.views.SessionRow project={project()} session={session()} />);
    expect(isReactOwned(first(container, ':scope > *'))).toBe(true);
    expect(isReactOwned(document.createElement('div'))).toBe(false);
  });
});

describe('the Archived section', () => {
  const archived = [session({ sessionId: 'a1', name: 'Old one', archived: 1 }), session({ sessionId: 'a2', name: 'Old two', archived: 1 })];
  const options = { showTrack: true, rowClass: 'pane-session archived' };

  test('closed it shows its toggle and the count; a click opens it and keeps that', () => {
    const s = setup();
    render(<s.views.ArchivedSection project={project()} sessions={archived} sectionKey="pane:p1" options={options} />);
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.queryByText('Old one')).toBeNull();

    fireEvent.click(screen.getByText('Archived'));
    expect(s.env.projectsUi.archivedOpen['pane:p1']).toBe(true);
    expect(s.helpers.saveProjectsUi).toHaveBeenCalledTimes(1);
    expect(s.env.refreshProjectViews).toHaveBeenCalledWith({ reason: 'sessions' });
  });

  test('open it shows the rows, and a click closes it', () => {
    const s = setup();
    s.env.projectsUi.archivedOpen['pane:p1'] = true;
    const { container } = render(<s.views.ArchivedSection project={project()} sessions={archived} sectionKey="pane:p1" options={options} />);
    expect(screen.getByText('Old one')).toBeInTheDocument();
    expect(screen.getByText('Old two')).toBeInTheDocument();
    expect(container.querySelector('.archived-toggle')?.className).toBe('archived-toggle open');
    expect(container.querySelector('.pane-session.archived')).not.toBeNull();

    fireEvent.click(screen.getByText('Archived'));
    expect('pane:p1' in s.env.projectsUi.archivedOpen).toBe(false);
    expect(s.helpers.saveProjectsUi).toHaveBeenCalledTimes(1);
  });

  test('the parts of the section draw the rows they were given models for', () => {
    const s = setup();
    s.env.projectsUi.archivedOpen['card:p1:t1'] = true;
    const models = archived.map((a) => s.views.sessionRowModel(project(), a, {}));
    const { container } = render(<s.views.ArchivedSectionParts project={project()} sessions={archived} sectionKey="card:p1:t1" options={options} rowModels={models} />);
    expect(container.querySelectorAll('[data-session-id]')).toHaveLength(2);
    expect(container.querySelector('[data-session-id="a1"] .pane-title')?.textContent).toBe('Old one');
    const closed = render(<s.views.ArchivedSectionParts project={project()} sessions={archived} sectionKey="nope" options={options} rowModels={models} />).container;
    expect(closed.querySelectorAll('[data-session-id]')).toHaveLength(0);
  });
});
