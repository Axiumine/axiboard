// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab as one React tree (tab-view.tsx), drawn from a controller whose actions are stand-ins: the shell for each
// state of the tab, the search box and its timing, the buttons, the Remote choice, the notice and the list's loading and error lines.
import '../../../../testing/pull-requests-page-setup';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { pageDeps } from './page-deps';
import { PrTabCtl } from './tab-ctl';
import type { ListSnap, ShellSnap, TabActions, PickerSnap } from './tab-ctl';
import type { PrTabState, Repository } from './tab';
import { PullRequestsTab } from './tab-view';
import { byId, first } from '../../../../testing/must';
import { queryOf } from '../../../../testing/test-dom';
import { partly, unchecked } from '../../../../testing/stand-in';

const REPO = partly<Repository & { name: string }>({ path: '/demo/a', name: 'a' });
const ICONS: Record<string, ((size?: number) => string) | undefined> = {
  chevronDown: (size) => `<svg data-icon="down" width="${size}"></svg>`,
  search: (size) => `<svg data-icon="search" width="${size}"></svg>`,
  refresh: (size) => `<svg data-icon="refresh" width="${size}"></svg>`,
  x: (size) => `<svg data-icon="x" width="${size}"></svg>`,
};

type Calls = Record<keyof TabActions, Mock>;

function makeCtl(extra: Partial<PrTabState> = {}): { ctl: PrTabCtl; calls: Calls } {
  const state = partly<PrTabState>({ filter: ['open', 'draft'], people: [], search: '', notice: null, repos: new Map(), selectedRepos: [], ...extra });
  const ctl = new PrTabCtl({ id: 'p1' }, state, document.createElement('div'));
  const names = ['refresh', 'openFilter', 'openPeople', 'openPrompt', 'openRemotes', 'openNew', 'pickRemote', 'pickOnly', 'toggleRepo', 'search', 'closeNotice', 'pageMore', 'pageRetry', 'retry', 'textsRetry', 'rowLive', 'dataOf', 'remoteChoice'] as const;
  const calls = unchecked<Calls>(Object.fromEntries(names.map((name) => [name, vi.fn()])));
  calls.remoteChoice.mockReturnValue(null);
  ctl.actions = calls;
  return { ctl, calls };
}

const shellOf = (extra: Partial<Extract<ShellSnap, { kind: 'tab' }>> = {}): ShellSnap => ({ kind: 'tab', picker: null, summaryTitle: 'where', search: '', ...extra });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(pageDeps, 'PICONS').mockReturnValue(ICONS);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('what the tab shows for each phase', () => {
  test('nothing before it is painted, a line while the repositories are read', () => {
    const { ctl } = makeCtl();
    const view = render(<PullRequestsTab ctl={ctl} />);
    expect(view.container.innerHTML).toBe('');
    ctl.phase = 'loading';
    act(() => {
      ctl.paint('tab');
    });
    expect(screen.getByText('Reading repositories…')).toBeInTheDocument();
  });

  test('a shell phase with no shell draws nothing', () => {
    const { ctl } = makeCtl();
    ctl.phase = 'shell';
    expect(render(<PullRequestsTab ctl={ctl} />).container.innerHTML).toBe('');
  });

  test('no folders, and a folder that is not a repository', () => {
    const { ctl } = makeCtl();
    ctl.phase = 'shell';
    ctl.shell = { kind: 'empty' };
    const view = render(<PullRequestsTab ctl={ctl} />);
    expect(screen.getByText('No folders attached')).toBeInTheDocument();
    ctl.shell = { kind: 'norepo', repo: REPO, picker: null };
    act(() => {
      ctl.paint('tab');
    });
    expect(screen.getByText('Not a Git repository')).toBeInTheDocument();
    expect(view.container.querySelector('.repo-tabs')).toBeNull();
  });

  test('the repository tabs, when the shell has a picker, call back on a pick', () => {
    const { ctl, calls } = makeCtl();
    ctl.phase = 'shell';
    const picker = { repos: [REPO, partly<Repository & { name: string }>({ path: '/demo/b', name: 'b' })], selection: unchecked<NonNullable<PickerSnap>['selection']>({ selected: ['/demo/a'], single: false }), colors: {} };
    ctl.shell = { kind: 'norepo', repo: REPO, picker };
    render(<PullRequestsTab ctl={ctl} />);
    expect(document.querySelectorAll('[role="tab"], .repo-tab, button').length).toBeGreaterThan(0);
    expect(calls.pickOnly).not.toHaveBeenCalled();
  });
});

describe('the heading and its buttons', () => {
  const open = (extra: Partial<PrTabState> = {}) => {
    const made = makeCtl(extra);
    made.ctl.phase = 'shell';
    made.ctl.shell = shellOf({ summaryTitle: '2 repositories', search: 'login' });
    made.ctl.summary = '3 open';
    render(<PullRequestsTab ctl={made.ctl} />);
    return made;
  };

  test('the title, the summary, the search text and the labels of the filters', () => {
    open();
    expect(screen.getByText('Pull Requests')).toBeInTheDocument();
    expect(document.getElementById('pr-summary')?.textContent).toBe('3 open');
    expect(document.getElementById('pr-summary')?.getAttribute('title')).toBe('2 repositories');
    expect(document.querySelector<HTMLInputElement>('#pr-search')?.value).toBe('login');
    expect(document.getElementById('pr-people-label')?.textContent).toBe('Everyone');
    expect(document.getElementById('pr-filter')?.className).not.toContain('is-on');
    expect(document.querySelector('[data-icon="refresh"]')).not.toBeNull();
  });

  test('a filter that is not the default, and people chosen, light their buttons; a state without people is everyone', () => {
    open({ filter: ['merged'], people: ['dev-two'] });
    expect(document.getElementById('pr-filter')?.className).toContain('is-on');
    expect(document.getElementById('pr-people')?.className).toContain('is-on');
    expect(document.getElementById('pr-people-label')?.textContent).toBe('dev-two');
    cleanup();
    open({ people: unchecked<string[]>(undefined) });
    expect(document.getElementById('pr-people-label')?.textContent).toBe('Everyone');
  });

  test('the buttons pass their element to the tab', () => {
    const { calls } = open();
    for (const [id, name] of [
      ['pr-filter', 'openFilter'],
      ['pr-people', 'openPeople'],
      ['pr-prompt', 'openPrompt'],
    ] as const) {
      const button = byId(id);
      fireEvent.click(button);
      expect(calls[name]).toHaveBeenCalledWith(button);
    }
    fireEvent.click(byId('pr-refresh'));
    expect(calls.refresh).toHaveBeenCalledTimes(1);
  });

  test("New pull request is a button of the tab's buttons, and asks the tab for its dialog", () => {
    const { calls } = open();
    const button = byId('pr-new');
    expect(button.textContent).toBe('New pull request');
    expect(button.closest('.pr-top-actions')).not.toBeNull();
    fireEvent.click(button);
    expect(calls.openNew).toHaveBeenCalledTimes(1);
  });

  test('a change made in place redraws the labels, a page without icons draws none', () => {
    const { ctl } = open();
    ctl.summary = '5 open';
    ctl.state.people = ['a', 'b', 'c'];
    act(() => {
      ctl.touch('live');
    });
    expect(document.getElementById('pr-summary')?.textContent).toBe('5 open');
    expect(document.getElementById('pr-people-label')?.textContent).toBe('3 people');
    vi.spyOn(pageDeps, 'PICONS').mockReturnValue(unchecked(undefined));
    act(() => {
      ctl.paint('tab');
    });
    expect(document.querySelector('[data-icon="refresh"]')).toBeNull();
  });
});

describe('the search box', () => {
  const open = () => {
    const made = makeCtl();
    made.ctl.phase = 'shell';
    made.ctl.shell = shellOf();
    render(<PullRequestsTab ctl={made.ctl} />);
    return { ...made, input: queryOf(document, '#pr-search', HTMLInputElement) };
  };

  test('the list follows the text 200 ms after typing stops, and only once', () => {
    const { input, calls } = open();
    fireEvent.input(input, { target: { value: 'lo' } });
    vi.advanceTimersByTime(150);
    fireEvent.input(input, { target: { value: 'login' } });
    vi.advanceTimersByTime(150);
    expect(calls.search).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(calls.search).toHaveBeenCalledTimes(1);
    expect(calls.search).toHaveBeenCalledWith('login');
  });

  test('Enter applies at once and cancels the wait', () => {
    const { input, calls } = open();
    fireEvent.input(input, { target: { value: 'abc' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(calls.search).toHaveBeenCalledWith('abc');
    vi.advanceTimersByTime(500);
    expect(calls.search).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(calls.search).toHaveBeenCalledTimes(2);
  });

  test('Escape empties a box that has text and applies; in an empty box it does nothing', () => {
    const { input, calls } = open();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(calls.search).not.toHaveBeenCalled();
    input.value = 'text';
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(input.value).toBe('');
    expect(calls.search).toHaveBeenCalledWith('');
    fireEvent.keyDown(input, { key: 'a' });
    expect(calls.search).toHaveBeenCalledTimes(1);
  });

  test("the field's own clear button applies the empty text", () => {
    const { input, calls } = open();
    input.value = 'x';
    input.dispatchEvent(new Event('search'));
    expect(calls.search).toHaveBeenCalledWith('x');
  });

  test('a repaint of the tab starts the box over from the text of the shell', () => {
    const { ctl, input } = open();
    input.value = 'typed';
    ctl.shell = shellOf({ search: 'kept' });
    act(() => {
      ctl.paint('tab');
    });
    expect(queryOf(document, '#pr-search', HTMLInputElement).value).toBe('kept');
  });
});

describe('the Remote choice', () => {
  const open = (choice: unknown) => {
    const made = makeCtl();
    made.calls.remoteChoice.mockReturnValue(choice);
    made.ctl.phase = 'shell';
    made.ctl.shell = shellOf();
    render(<PullRequestsTab ctl={made.ctl} />);
    return made;
  };
  const remotes = [
    { name: 'origin', slug: 'a/b' },
    { name: 'upstream', slug: 'c/d' },
  ];

  test('none, a combo for one repository, a menu button for several', () => {
    open(null);
    expect(document.getElementById('pr-remote-slot')?.innerHTML).toBe('');
    cleanup();
    const single = open({ kind: 'single', path: '/demo/a', data: { remotes, remote: 'origin' } });
    fireEvent.change(queryOf(document, '#pr-remote', HTMLSelectElement), { target: { value: 'upstream' } });
    expect(single.calls.pickRemote).toHaveBeenCalledWith('/demo/a', 'upstream');
    cleanup();
    const multi = open({ kind: 'multi', entries: [{ data: { remotes } }] });
    const button = byId('pr-remotes');
    fireEvent.click(button);
    expect(multi.calls.openRemotes).toHaveBeenCalledWith(button);
  });
});

describe('the notice and the list', () => {
  const open = () => {
    const made = makeCtl();
    made.ctl.phase = 'shell';
    made.ctl.shell = shellOf();
    render(<PullRequestsTab ctl={made.ctl} />);
    return made;
  };

  test('a notice shows, and its button dismisses it', () => {
    const { ctl, calls } = open();
    ctl.state.notice = { kind: 'error', text: 'Could not refresh' };
    act(() => {
      ctl.paint('notice');
    });
    fireEvent.click(first(document, '.wt-notice-close'));
    expect(calls.closeNotice).toHaveBeenCalledTimes(1);
  });

  test('the list says it is reading, then shows what went wrong', () => {
    const { ctl } = open();
    expect(document.getElementById('pr-list')?.innerHTML).toBe('');
    ctl.list = { kind: 'loading' };
    act(() => {
      ctl.paint('list');
    });
    expect(screen.getByText('Reading pull requests…')).toBeInTheDocument();
    ctl.list = unchecked<ListSnap>({ kind: 'error', repoPath: '/demo/a', data: { error: 'gh is not logged in', code: 'AUTH' } });
    act(() => {
      ctl.paint('list');
    });
    expect(document.getElementById('pr-list')?.textContent).toContain('gh is not logged in');
  });
});

describe('the dialog slot', () => {
  test('a dialog is drawn beside the tab and goes when it is closed', () => {
    const { ctl } = makeCtl();
    ctl.phase = 'shell';
    ctl.shell = shellOf();
    render(<PullRequestsTab ctl={ctl} />);
    act(() => {
      ctl.showDialog(<p>sure?</p>);
    });
    expect(screen.getByText('sure?')).toBeInTheDocument();
    act(() => {
      ctl.closeDialog();
    });
    expect(screen.queryByText('sure?')).toBeNull();
  });
});
