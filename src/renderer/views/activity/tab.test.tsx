// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab: what it shows from the overview, how it reads again, what a press on a signal, a tool or a result does, and how
// it goes away when the project turns it off; the entry in the tab bar and the island that draws the tab.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ALL_ON, changeListeners, installApi, makeAction, makeOverview, makePage, makeProject, makeSignal, sinceArg } from './activity.scenarios';

const opened = vi.hoisted(() => ({ conversation: vi.fn(), started: vi.fn() }));
vi.mock('./openers', () => ({ openConversation: opened.conversation, openStartedSession: opened.started }));

import { ActivityTab } from './ActivityTab';
import { ActivityTabEntry } from './ActivityTabEntry';
import { renderActivityTab } from './activity-island';
import { SETTLE_MS } from './use-activity';
import { isMounted, unmountIsland } from '../../app/mount';
import { callsOf, must } from '../../../../testing/must';
import type { ReactNode } from 'react';
import type { ActivityApi } from '../../../common/ipc/activity-api';

let restore: () => void = () => undefined;
const changes = changeListeners();
const getActivity = vi.fn<ActivityApi['getActivity']>();
const getActivitySettings = vi.fn();
const searchActivity = vi.fn();
const reviewActivity = vi.fn();
const project = makeProject();

beforeEach(() => {
  opened.conversation.mockReset();
  opened.started.mockReset();
  getActivity.mockReset().mockResolvedValue(makeOverview());
  getActivitySettings.mockReset().mockResolvedValue(ALL_ON);
  searchActivity.mockReset().mockResolvedValue(makePage([makeAction({ id: 7, sessionId: 's2', target: 'git push' })]));
  reviewActivity.mockReset().mockResolvedValue({ sessionId: 'new1' });
  restore = installApi({ getActivity, getActivitySettings, searchActivity, reviewActivity, onActivityChanged: changes.api });
});
afterEach(() => {
  restore();
  vi.useRealTimers();
});

const body = (): HTMLElement => document.body.appendChild(document.createElement('div'));
const open = async (props: { onLeave?: () => void; el?: HTMLElement } = {}): Promise<HTMLElement> => {
  const el = props.el ?? body();
  render(<ActivityTab project={project} body={el} onLeave={props.onLeave ?? vi.fn()} />);
  await screen.findByRole('heading', { name: 'Sessions' });
  return el;
};

describe('ActivityTab', () => {
  test('loads, then shows the bar and every section the project has on', async () => {
    const el = await open();
    expect(el).toHaveClass('ac-body');
    expect(sinceArg(getActivity.mock.lastCall)).toMatch(/^\d{4}-/);
    for (const name of ['Signals', 'Reviews of the harness', 'Tokens and cost', 'Tools most used', 'Commands that come back', 'Sessions', 'Actions']) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(screen.getByText('git push')).toBeInTheDocument());
  });

  test('a loading note first, and the class of the page body is taken off when the tab goes', () => {
    getActivity.mockReturnValue(new Promise(() => undefined));
    const el = body();
    const { unmount } = render(<ActivityTab project={project} body={el} onLeave={vi.fn()} />);
    expect(screen.getByText('Loading the activity...')).toBeInTheDocument();
    expect(el).toHaveClass('ac-body');
    unmount();
    expect(el).not.toHaveClass('ac-body');
  });

  test('the sections the project turned off are not there', async () => {
    getActivity.mockResolvedValue(makeOverview({ settings: { ...ALL_ON, cost: false, review: false } }));
    await open();
    for (const name of ['Signals', 'Reviews of the harness', 'Tokens and cost']) expect(screen.queryByRole('heading', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review the sessions' })).toBeNull();
  });

  test('the largest outputs open their session, and the signal of them is with the others', async () => {
    const largest = [{ ...makeAction({ id: 9, outputChars: 30_000 }), title: 'Fix the export' }];
    const outputSignals = [makeSignal({ kind: 'large-output', subject: 'npm test' })];
    getActivity.mockResolvedValue(makeOverview({ largest, outputSignals }));
    await open();
    const section = must(screen.getByRole('heading', { name: 'Largest outputs' }).closest<HTMLElement>('section'));
    expect(within(section).getByText('30 k chars')).toBeInTheDocument();
    expect(screen.getByText(/very long output/)).toBeInTheDocument();
    fireEvent.click(within(section).getByRole('button', { name: 'Fix the export' }));
    expect(screen.getByRole('button', { name: /Fix the export/, expanded: true })).toBeInTheDocument();
  });

  test('a large output shows where it happened, and one of a session the list does not hold opens its conversation', async () => {
    const largest = [{ ...makeAction({ id: 9, sessionId: 'old', callId: 'c9', outputChars: 30_000 }), title: 'Old session' }];
    getActivity.mockResolvedValue(makeOverview({ largest }));
    await open();
    const section = must(screen.getByRole('heading', { name: 'Largest outputs' }).closest<HTMLElement>('section'));
    fireEvent.click(within(section).getByRole('button', { name: 'Old session' }));
    expect(opened.conversation.mock.lastCall).toEqual(['old', 'Old session']);
    fireEvent.click(within(section).getByRole('button', { name: 'Show' }));
    expect(opened.conversation.mock.lastCall).toEqual(['old', 'Old session', { id: 'c9', at: must(largest[0]).at }]);
  });

  test('a project that keeps no sizes, or with none yet, has no section of them', async () => {
    getActivity.mockResolvedValue(makeOverview({ largest: [] }));
    await open();
    expect(screen.queryByRole('heading', { name: 'Largest outputs' })).toBeNull();
  });

  test('a cost with nothing to show is not a section', async () => {
    getActivity.mockResolvedValue(makeOverview({ usage: [], weeks: [] }));
    await open();
    expect(screen.queryByRole('heading', { name: 'Tokens and cost' })).toBeNull();
  });

  test('a period asks again, with the other start; All asks for none', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(getActivity).toHaveBeenLastCalledWith('p1', undefined));
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => expect(getActivity).toHaveBeenCalledTimes(3));
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('nothing yet, and nothing in a period; the bar stays', async () => {
    getActivity.mockResolvedValue(makeOverview({ totals: { sessions: 0, actions: 0, errors: 0, agents: 0 }, sessions: [] }));
    render(<ActivityTab project={project} body={body()} onLeave={vi.fn()} />);
    expect(await screen.findByText('Nothing in this period. Try a longer one.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sessions' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(await screen.findByText(/^Nothing yet\./)).toBeInTheDocument();
  });

  test('nothing yet while the past is still being read says more is coming', async () => {
    getActivity.mockResolvedValue(makeOverview({ totals: { sessions: 0, actions: 0, errors: 0, agents: 0 }, sessions: [], progress: { done: 1, total: 9 } }));
    render(<ActivityTab project={project} body={body()} onLeave={vi.fn()} />);
    expect(await screen.findByText(/as the past ones are read/)).toBeInTheDocument();
  });

  test('an error with nothing read says so and offers to try again', async () => {
    getActivity.mockResolvedValueOnce({ error: 'The index is closed.' });
    render(<ActivityTab project={project} body={body()} onLeave={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('The index is closed.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Sessions' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('an error after a read is shown above what was read', async () => {
    await open();
    getActivity.mockResolvedValueOnce({ error: 'Busy.' });
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Busy.');
    expect(screen.getByRole('heading', { name: 'Sessions' })).toBeInTheDocument();
  });

  test('a press on a signal asks the search for its actions and takes the user there', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /npm run build/ }));
    await waitFor(() => expect(searchActivity).toHaveBeenLastCalledWith('p1', expect.objectContaining({ signal: { kind: 'repeated-command', subject: 'npm run build' } })));
    expect(screen.getByText('Signal: npm run build')).toBeInTheDocument();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  test('a press on a tool or a command asks for that tool or that text', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: /^Read/ }));
    await waitFor(() => expect(searchActivity).toHaveBeenLastCalledWith('p1', expect.objectContaining({ tool: 'Read' })));
    expect(screen.getByRole('combobox', { name: 'Tool' })).toHaveValue('Read');
    fireEvent.click(screen.getByRole('button', { name: /npm test/ }));
    await waitFor(() => expect(searchActivity).toHaveBeenLastCalledWith('p1', expect.objectContaining({ text: 'npm test' })));
    expect(screen.getByRole('combobox', { name: 'Tool' })).toHaveValue('');
  });

  test('a session opens in place; a result opens its session and takes the user to it; a second press closes it', async () => {
    await open();
    const row = must(document.getElementById('ac-session-s1'));
    searchActivity.mockResolvedValue(makePage([makeAction({ id: 7, sessionId: 's2', target: 'git push' })]));
    fireEvent.click(within(row).getByRole('button', { name: /Fix the export/ }));
    await waitFor(() => expect(row.querySelector('.ac-timeline')).not.toBeNull());
    fireEvent.click(within(row).getByRole('button', { name: /Fix the export/ }));
    expect(row.querySelector('.ac-timeline')).toBeNull();
    const result = await screen.findByText('git push');
    fireEvent.click(within(must(result.closest<HTMLElement>('li'))).getByRole('button', { name: 'Plan the release' }));
    await waitFor(() => expect(document.querySelector('#ac-session-s2 .ac-timeline')).not.toBeNull());
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    fireEvent.click(within(must(result.closest<HTMLElement>('li'))).getByRole('button', { name: 'Plan the release' }));
    expect(document.querySelectorAll('.ac-timeline')).toHaveLength(1);
  });

  test('what the user opened stays when the tab is drawn again, and when more of the past was read', async () => {
    const changed = changeListeners();
    restore();
    restore = installApi({ getActivity, getActivitySettings, searchActivity, onActivityChanged: changed.api });
    const first = render(<ActivityTab project={project} body={body()} onLeave={vi.fn()} />);
    const row = await screen.findByRole('button', { name: /Fix the export/ });
    fireEvent.click(row);
    await waitFor(() => expect(document.querySelector('#ac-session-s1 .ac-timeline')).not.toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(getActivity).toHaveBeenLastCalledWith('p1', undefined));
    vi.useFakeTimers();
    getActivity.mockClear();
    act(() => changed.fire('p1'));
    await act(async () => {
      vi.advanceTimersByTime(SETTLE_MS);
      await Promise.resolve();
    });
    expect(getActivity).toHaveBeenCalledTimes(1);
    expect(document.querySelector('#ac-session-s1 .ac-timeline')).not.toBeNull();
    vi.useRealTimers();
    first.unmount();
    render(<ActivityTab project={project} body={body()} onLeave={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('#ac-session-s1 .ac-timeline')).not.toBeNull();
  });

  test('turned off while open, it asks the page to leave; while on, it does not', async () => {
    const onLeave = vi.fn();
    await open({ onLeave });
    expect(onLeave).not.toHaveBeenCalled();
    getActivitySettings.mockResolvedValue({ ...ALL_ON, view: false });
    act(() => changes.fire(null));
    await waitFor(() => expect(onLeave).toHaveBeenCalled());
  });

  test('with another tab drawn in its place it reads nothing more, and does not take the page to the Overview', async () => {
    const onLeave = vi.fn();
    await open({ onLeave });
    const reads = callsOf(getActivity).length;
    document.querySelector('.ac-root')?.parentElement?.remove();
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    act(() => changes.fire('p1'));
    await waitFor(() => expect(getActivitySettings.mock.results.length).toBeGreaterThan(1));
    await act(
      () =>
        new Promise((resolve) => {
          setTimeout(resolve, 600);
        }),
    );
    expect(onLeave).not.toHaveBeenCalled();
    expect(getActivity).toHaveBeenCalledTimes(reads);
  });

  test('without the index it leaves too', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    const onLeave = vi.fn();
    render(<ActivityTab project={project} body={body()} onLeave={onLeave} />);
    await waitFor(() => expect(onLeave).toHaveBeenCalled());
  });

  test('the review button starts a session and shows it', async () => {
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Review the sessions' }));
    await waitFor(() => expect(opened.started).toHaveBeenCalledWith('new1'));
  });
});

describe('ActivityTabEntry', () => {
  const tab = vi.fn((name: string, className: string, title: string | undefined, children: ReactNode) => (
    <button type="button" data-tab={name} className={className} title={title}>
      {children}
    </button>
  ));

  test('the tab is there while the settings are not known, and while the index and the tab are on', async () => {
    getActivitySettings.mockReturnValue(new Promise(() => undefined));
    const first = render(<ActivityTabEntry projectId="p1" tab={tab} />);
    expect(screen.getByRole('button', { name: 'Activity' })).toHaveAttribute('data-tab', 'activity');
    first.unmount();
    getActivitySettings.mockResolvedValue(ALL_ON);
    render(<ActivityTabEntry projectId="p1" tab={tab} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'Activity' })).toBeInTheDocument();
  });

  test('the tab is gone when the project turned the tab or the index off, and is back when it turns it on', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, view: false });
    render(<ActivityTabEntry projectId="p1" tab={tab} />);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Activity' })).toBeNull());
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    act(() => changes.fire('p1'));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole('button', { name: 'Activity' })).toBeNull();
    getActivitySettings.mockResolvedValue(ALL_ON);
    act(() => changes.fire('p1'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Activity' })).toBeInTheDocument());
  });
});

describe('renderActivityTab', () => {
  test('draws the tab in the body of the page, and again in place of itself', async () => {
    const el = body();
    renderActivityTab(project, el, vi.fn());
    expect(isMounted(el)).toBe(true);
    await waitFor(() => expect(el.querySelector('#ac-sessions')).not.toBeNull());
    renderActivityTab(project, el, vi.fn());
    await waitFor(() => expect(el.querySelector('#ac-sessions')).not.toBeNull());
    expect(el.querySelectorAll('.ac-root')).toHaveLength(1);
    unmountIsland(el, { sync: true });
  });

  test('the root of a body the page left behind is dropped; one whose DOM was replaced does not stop the next draw', async () => {
    const first = body();
    renderActivityTab(project, first, vi.fn());
    first.remove();
    const second = body();
    renderActivityTab(project, second, vi.fn());
    expect(isMounted(first)).toBe(false);
    await waitFor(() => expect(second.querySelector('#ac-sessions')).not.toBeNull());
    second.replaceChildren();
    const again = vi.fn();
    expect(() => renderActivityTab(project, second, again)).not.toThrow();
    await waitFor(() => expect(second.querySelector('#ac-sessions')).not.toBeNull());
    unmountIsland(second, { sync: true });
  });
});
