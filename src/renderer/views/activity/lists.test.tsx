// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the tab: a row, the list round it, a session's timeline, the sessions and the search.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/dom-query';
import { installApi, makeAction, makePage, makeSession } from './activity.scenarios';

const opened = vi.hoisted(() => ({ conversation: vi.fn(), started: vi.fn() }));
vi.mock('./openers', () => ({ openConversation: opened.conversation, openStartedSession: opened.started }));

import { UNTYPED_AGENT } from '../../../../shared/src/activity-text';
import { ActionList } from './ActionList';
import { AgentFilter } from './AgentFilter';
import { ActionRow } from './ActionRow';
import { NO_FILTER, isFiltering, searchOf } from './filter';
import { SEARCH_DEBOUNCE_MS, SearchSection } from './SearchSection';
import { SessionsSection } from './SessionsSection';
import { Timeline } from './Timeline';
import type { ActionPages } from './use-action-pages';
import { instance } from '../../../../testing/must';

let restore: () => void;
const writeClipboard = vi.fn();
const searchActivity = vi.fn();
beforeEach(() => {
  opened.conversation.mockReset();
  writeClipboard.mockReset();
  searchActivity.mockReset().mockResolvedValue(makePage([]));
  restore = installApi({ writeClipboard, searchActivity });
});
afterEach(() => {
  restore();
  vi.useRealTimers();
});

/** Where makeAction() happened. */
const CALL = { id: 'c1', at: makeAction().at };
const pages = (patch: Partial<ActionPages> = {}): ActionPages => ({ actions: [], titles: {}, more: false, agents: [], loading: false, loadingMore: false, error: null, showMore: vi.fn(), retry: vi.fn(), ...patch });

describe('ActionRow', () => {
  test('the hour, the tool, the target, how it ended and how long it took', () => {
    const { container } = render(
      <ul>
        <ActionRow action={makeAction()} />
      </ul>,
    );
    const row = container.querySelector('.ac-action');
    expect(row?.querySelector('.ac-action-time')?.textContent).toBe('10:15:30');
    expect(row?.querySelector('.ac-action-tool')?.textContent).toBe('Bash');
    expect(row?.querySelector('.ac-action-target')?.getAttribute('title')).toBe('npm test');
    expect(screen.getByRole('img', { name: 'Finished' }).textContent).toBe('\u2713');
    expect(row?.querySelector('.ac-action-duration')?.textContent).toBe('3 s');
    expect(row?.querySelector('.ac-action-session')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Copy the target' }));
    expect(writeClipboard).toHaveBeenCalledWith('npm test');
  });

  test('a subagent is marked, an MCP tool is named by its server, an open action has no duration, and no target has nothing to copy', () => {
    const { container } = render(
      <ul>
        <ActionRow action={makeAction({ agent: 'explorer', tool: 'mcp__plugin_demo_srv__find', target: '', state: 'open', durationMs: null })} />
      </ul>,
    );
    expect(container.querySelector('.ac-action-tool')?.textContent).toBe('srv: findsubagent');
    expect(screen.getByTitle('Done by the subagent explorer')).toBeInTheDocument();
    expect(container.querySelector('.ac-action-duration')?.textContent).toBe('');
    expect(screen.queryByRole('button', { name: 'Copy the target' })).toBeNull();
    expect(screen.getByRole('img', { name: 'No result yet' })).toBeInTheDocument();
  });

  test('in a list across sessions it writes the day and links to the session', () => {
    const onOpen = vi.fn();
    const { container } = render(
      <ul>
        <ActionRow action={makeAction({ state: 'error' })} session={{ title: 'Fix the export', onOpen }} />
      </ul>,
    );
    expect(container.querySelector('.ac-action-time')?.textContent).toBe('Dec 18, 10:15');
    expect(container.querySelector('.ac-action--error')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Fix the export' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('the way to an action in its conversation', () => {
  test("is on each action of the session itself, and not on a subagent's", () => {
    const onShow = vi.fn();
    const mine = makeAction({ id: 1, callId: 'c1' });
    render(<ActionList onShow={onShow} pages={pages({ actions: [mine, makeAction({ id: 2, agent: 'explorer' })] })} empty="-" />);
    const buttons = screen.getAllByRole('button', { name: 'Show' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(must(buttons[0]));
    expect(onShow).toHaveBeenCalledWith(mine);
  });

  test('a row with no way to it has no button', () => {
    render(
      <ul>
        <ActionRow action={makeAction()} />
      </ul>,
    );
    expect(screen.queryByRole('button', { name: 'Show' })).toBeNull();
  });
});

describe('ActionList', () => {
  test('loading, nothing found and the error with its retry', () => {
    const retry = vi.fn();
    const { rerender } = render(<ActionList onShow={vi.fn()} pages={pages({ loading: true })} empty="Nothing here." />);
    expect(screen.getByText('Loading the actions...')).toBeInTheDocument();
    expect(screen.queryByText('Nothing here.')).toBeNull();
    rerender(<ActionList onShow={vi.fn()} pages={pages()} empty="Nothing here." />);
    expect(screen.getByText('Nothing here.')).toBeInTheDocument();
    rerender(<ActionList onShow={vi.fn()} pages={pages({ error: 'It failed.', retry })} empty="Nothing here." />);
    expect(screen.queryByText('Nothing here.')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('It failed.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  test('the actions, with "Show more" while there are more', () => {
    const showMore = vi.fn();
    const { rerender } = render(<ActionList onShow={vi.fn()} pages={pages({ actions: [makeAction({ id: 1 }), makeAction({ id: 2, tool: 'Read' })], more: true, showMore })} empty="-" sessionOf={() => ({ title: 'S', onOpen: vi.fn() })} />);
    expect(document.querySelectorAll('.ac-action')).toHaveLength(2);
    expect(document.querySelectorAll('.ac-action-session')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(showMore).toHaveBeenCalledTimes(1);
    rerender(<ActionList onShow={vi.fn()} pages={pages({ actions: [makeAction()], more: true, loadingMore: true })} empty="-" />);
    expect(screen.getByRole('button', { name: 'Loading...' })).toBeDisabled();
    expect(document.querySelectorAll('.ac-action-session')).toHaveLength(0);
    rerender(<ActionList onShow={vi.fn()} pages={pages({ actions: [makeAction()] })} empty="-" />);
    expect(screen.queryByRole('button', { name: /more/i })).toBeNull();
  });
});

describe('Timeline', () => {
  test("a session's actions from the first, the filter of the errors and the way into the conversation", async () => {
    searchActivity
      .mockResolvedValueOnce(makePage([makeAction({ id: 1 })]))
      .mockResolvedValueOnce(makePage([]))
      .mockResolvedValueOnce(makePage([]));
    render(<Timeline projectId="p1" session={makeSession()} round={0} />);
    await waitFor(() => expect(document.querySelectorAll('.ac-action')).toHaveLength(1));
    expect(searchActivity).toHaveBeenCalledWith('p1', { sessionId: 's1', limit: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(opened.conversation).toHaveBeenCalledWith('s1', 'Fix the export', CALL);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only errors' }));
    await waitFor(() => expect(screen.getByText('No action of this session failed.')).toBeInTheDocument());
    expect(searchActivity).toHaveBeenLastCalledWith('p1', { sessionId: 's1', state: 'error', limit: 100 });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only errors' }));
    await waitFor(() => expect(screen.getByText('This session has no action in the period.')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Open the conversation' }));
    expect(opened.conversation).toHaveBeenCalledWith('s1', 'Fix the export');
  });
});

describe('SessionsSection', () => {
  const sessions = [makeSession(), makeSession({ sessionId: 's2', title: 'Plan the release', cli: 'codex', errors: 0, actions: 1, usage: [] })];

  test('a row for each session: title, CLI, when, actions, errors, tokens and cost', () => {
    render(<SessionsSection projectId="p1" sessions={sessions} showCost open={[]} onToggle={vi.fn()} round={0} />);
    const first = must(document.getElementById('ac-session-s1'));
    expect(within(first).getByText('Fix the export')).toBeInTheDocument();
    expect(within(first).getByText('Claude Code')).toBeInTheDocument();
    expect(within(first).getByText('Dec 18, 10:00')).toBeInTheDocument();
    expect(within(first).getByText('12 actions')).toBeInTheDocument();
    expect(within(first).getByText('2 errors')).toHaveClass('is-error');
    expect(within(first).getByText('572 k tokens · $1.50')).toBeInTheDocument();
    const second = must(document.getElementById('ac-session-s2'));
    expect(within(second).getByText('1 action')).toBeInTheDocument();
    expect(within(second).getByText('0 errors')).not.toHaveClass('is-error');
    expect(second.querySelector('.ac-session-usage')?.textContent).toBe('');
    expect(first.querySelector('.ac-timeline')).toBeNull();
  });

  test('a press toggles the timeline of the row; an open one is shown in place', async () => {
    searchActivity.mockResolvedValue(makePage([makeAction()]));
    const onToggle = vi.fn();
    render(<SessionsSection projectId="p1" sessions={sessions} showCost={false} open={['s2']} onToggle={onToggle} round={0} />);
    expect(document.querySelector('.ac-session-usage')).toBeNull();
    await waitFor(() => expect(document.querySelectorAll('#ac-session-s2 .ac-action')).toHaveLength(1));
    expect(screen.getAllByRole('button', { expanded: true })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Fix the export/ }));
    expect(onToggle).toHaveBeenCalledWith('s1');
  });

  test('no session says so', () => {
    render(<SessionsSection projectId="p1" sessions={[]} showCost open={[]} onToggle={vi.fn()} round={0} />);
    expect(screen.getByText('No session did anything in this period.')).toBeInTheDocument();
  });
});

describe('SearchSection', () => {
  const tools = [
    { tool: 'Bash', count: 3, errors: 0 },
    { tool: 'mcp__srv__find', count: 1, errors: 0 },
  ];
  const sessions = [makeSession()];
  const props = () => ({ projectId: 'p1', tools, sessions, filter: NO_FILTER, onFilter: vi.fn(), since: undefined, onOpenSession: vi.fn(), round: 0 });

  test('the newest first, within the period; a result opens its session, or its conversation when the tab does not list it', async () => {
    searchActivity.mockResolvedValue(makePage([makeAction({ id: 1 }), makeAction({ id: 2, sessionId: 'abcdef123456' })]));
    const p = props();
    render(<SearchSection {...p} since="2026-12-01T00:00:00.000Z" />);
    await waitFor(() => expect(document.querySelectorAll('.ac-action')).toHaveLength(2));
    expect(searchActivity).toHaveBeenCalledWith('p1', { since: '2026-12-01T00:00:00.000Z', limit: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Fix the export' }));
    expect(p.onOpenSession).toHaveBeenCalledWith('s1');
    fireEvent.click(screen.getByRole('button', { name: 'Session abcdef12' }));
    expect(opened.conversation).toHaveBeenCalledWith('abcdef123456', 'Session abcdef12');
    const [known, other] = screen.getAllByRole('button', { name: 'Show' });
    fireEvent.click(must(known));
    expect(opened.conversation).toHaveBeenLastCalledWith('s1', 'Fix the export', CALL);
    fireEvent.click(must(other));
    expect(opened.conversation).toHaveBeenLastCalledWith('abcdef123456', 'Session abcdef12', CALL);
  });

  test('a session the tab does not list has the title that came with the page, and with the next one', async () => {
    searchActivity.mockResolvedValueOnce({ ...makePage([makeAction({ id: 9, sessionId: 'old-1' })], true), titles: { 'old-1': 'Older work' } }).mockResolvedValueOnce({ ...makePage([makeAction({ id: 8, sessionId: 'old-2' })]), titles: { 'old-2': 'Oldest work' } });
    render(<SearchSection {...props()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Oldest work' }));
    expect(opened.conversation).toHaveBeenCalledWith('old-2', 'Oldest work');
    expect(screen.getByRole('button', { name: 'Older work' })).toBeInTheDocument();
  });

  test('a signal is named over the list and asked with the rest, until it is taken away', async () => {
    const p = props();
    const signal = { kind: 'throwaway-script' as const, subject: 'python' };
    render(<SearchSection {...p} filter={{ ...NO_FILTER, text: 'json', signal }} />);
    await waitFor(() => expect(screen.getByText('No action matches.')).toBeInTheDocument());
    expect(searchActivity).toHaveBeenLastCalledWith('p1', { text: 'json', signal, limit: 100 });
    expect(screen.getByText('Signal: Scripts in python, written in the command')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show every action' }));
    expect(p.onFilter).toHaveBeenCalledWith({ ...NO_FILTER, text: 'json' });
  });

  test('the filter is asked as it is; the empty text says no action matches only while filtering', async () => {
    const p = props();
    const { rerender } = render(<SearchSection {...p} />);
    await waitFor(() => expect(screen.getByText('No action in this period.')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    rerender(<SearchSection {...p} filter={{ ...NO_FILTER, text: 'npm', tool: 'Bash', onlyErrors: true }} />);
    await waitFor(() => expect(screen.getByText('No action matches.')).toBeInTheDocument());
    expect(searchActivity).toHaveBeenLastCalledWith('p1', { text: 'npm', tool: 'Bash', state: 'error', limit: 100 });
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(p.onFilter).toHaveBeenCalledWith(NO_FILTER);
  });

  test('the tool and the errors change the filter; a tool that is not in the list is still a choice', async () => {
    const p = props();
    const { rerender } = render(<SearchSection {...p} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Tool' }), { target: { value: 'mcp__srv__find' } });
    expect(p.onFilter).toHaveBeenLastCalledWith({ ...NO_FILTER, tool: 'mcp__srv__find' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Only errors' }));
    expect(p.onFilter).toHaveBeenLastCalledWith({ ...NO_FILTER, onlyErrors: true });
    expect(screen.getByRole('option', { name: 'srv: find' })).toBeInTheDocument();
    rerender(<SearchSection {...p} filter={{ ...NO_FILTER, tool: 'Edit' }} />);
    expect(screen.getByRole('option', { name: 'Edit' })).toBeInTheDocument();
    rerender(<SearchSection {...p} filter={{ ...NO_FILTER, tool: 'Bash' }} />);
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await act(async () => {
      await Promise.resolve();
    });
  });

  test('typing waits before it asks, and a text set from outside replaces what was typed', async () => {
    vi.useFakeTimers();
    const p = props();
    const { rerender } = render(<SearchSection {...p} />);
    const input = screen.getByRole('searchbox', { name: 'Search the actions' });
    fireEvent.change(input, { target: { value: 'ls' } });
    fireEvent.change(input, { target: { value: 'lsof' } });
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    });
    expect(p.onFilter).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(p.onFilter).toHaveBeenCalledTimes(1);
    expect(p.onFilter).toHaveBeenCalledWith({ ...NO_FILTER, text: 'lsof' });
    rerender(<SearchSection {...p} filter={{ ...NO_FILTER, text: 'lsof' }} />);
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 2);
    });
    expect(p.onFilter).toHaveBeenCalledTimes(1);
    rerender(<SearchSection {...p} filter={{ ...NO_FILTER, text: 'npm run build' }} />);
    expect(instance(input, HTMLInputElement).value).toBe('npm run build');
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS * 2);
    });
    expect(p.onFilter).toHaveBeenCalledTimes(1);
    await act(async () => {
      await Promise.resolve();
    });
  });
});

describe('the subagents', () => {
  const agents = [
    { type: 'code-reviewer', count: 12, errors: 0 },
    { type: 'Explore', count: 40, errors: 2 },
    { type: null, count: 1, errors: 1 },
  ];
  const withAgents = () => ({ ...makePage([makeAction({ id: 1 })]), agents });
  const chips = (): (string | null)[] =>
    within(screen.getByRole('group', { name: 'Agent' }))
      .getAllByRole('button')
      .map((button) => button.textContent);

  test('an action says the type of its subagent, with its task and model in the tooltip', () => {
    render(
      <ul>
        <ActionRow action={makeAction({ agent: 'ab12', subagent: { type: 'Explore', task: 'Find the parser', model: 'model-a' } })} />
      </ul>,
    );
    expect(screen.getByText('Explore').getAttribute('title')).toBe('Done by the Explore subagent ab12\nTask: Find the parser\nModel: model-a');
  });

  test('a subagent with no known type is marked as one', () => {
    render(
      <ul>
        <ActionRow action={makeAction({ agent: 'ab12', subagent: { type: null, task: null, model: 'model-a' } })} />
      </ul>,
    );
    expect(screen.getByText('subagent').getAttribute('title')).toBe('Done by the subagent ab12\nModel: model-a');
  });

  test('a timeline filters by agent, with the counts the computer gives', async () => {
    searchActivity.mockResolvedValue(withAgents());
    render(<Timeline projectId="p1" session={makeSession()} round={0} />);
    await waitFor(() => expect(chips()).toEqual(['All', 'Main agent', 'code-reviewer (12)', 'Explore (40, 2 errors)', 'subagent (1, 1 error)']));
    for (const [name, agentType] of [
      ['Explore (40, 2 errors)', 'Explore'],
      ['Main agent', ':main'],
      ['subagent (1, 1 error)', ':other'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name }));
      await waitFor(() => expect(searchActivity).toHaveBeenLastCalledWith('p1', { sessionId: 's1', agentType, limit: 100 }));
      expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
    }
    searchActivity.mockResolvedValue({ ...makePage([]), agents });
    fireEvent.click(screen.getByRole('button', { name: 'code-reviewer (12)' }));
    await waitFor(() => expect(screen.getByText('No action matches.')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    await waitFor(() => expect(searchActivity).toHaveBeenLastCalledWith('p1', { sessionId: 's1', limit: 100 }));
  });

  test('a filter left on stays to be taken off when its subagents are gone', () => {
    const onChange = vi.fn();
    const { rerender, container } = render(<AgentFilter agents={[]} value="" onChange={onChange} />);
    expect(container.textContent).toBe('');
    rerender(<AgentFilter agents={[]} value="Explore" onChange={onChange} />);
    expect(chips()).toEqual(['All', 'Main agent', 'Explore (0)']);
    rerender(<AgentFilter agents={[]} value={UNTYPED_AGENT} onChange={onChange} />);
    expect(chips()).toEqual(['All', 'Main agent', 'subagent (0)']);
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(onChange).toHaveBeenCalledWith('');
  });

  test('the search filters by agent too, and its other parts stay', async () => {
    searchActivity.mockResolvedValue(withAgents());
    const onFilter = vi.fn();
    render(<SearchSection projectId="p1" tools={[]} sessions={[]} filter={{ ...NO_FILTER, text: 'npm' }} onFilter={onFilter} since={undefined} onOpenSession={vi.fn()} round={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explore (40, 2 errors)' }));
    expect(onFilter).toHaveBeenCalledWith({ ...NO_FILTER, text: 'npm', agent: 'Explore' });
  });
});

test('any part of a filter alone is a filter on', () => {
  const parts = [{ text: 'npm' }, { tool: 'Bash' }, { onlyErrors: true }, { agent: 'Explore' }, { signal: { kind: 'retried' as const, subject: 'npm' } }];
  expect(isFiltering(NO_FILTER)).toBe(false);
  expect(parts.map((part) => isFiltering({ ...NO_FILTER, ...part }))).toEqual(parts.map(() => true));
});

test('the question for the engine names the agent that was chosen', () => {
  expect(searchOf({ ...NO_FILTER, agent: 'Explore' })).toEqual({ agentType: 'Explore' });
});
