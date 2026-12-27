// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sections of the tab: the bar and the review button, the signals and reviews, tokens and cost, the tools and the commands.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/dom-query';
import { ALL_ON, installApi, makeOverview, makeProject, makeReview, makeSignal, makeUsage, makeWeek } from './activity.scenarios';

const opened = vi.hoisted(() => ({ conversation: vi.fn(), started: vi.fn(), schedule: vi.fn() }));
vi.mock('./openers', () => ({ openConversation: opened.conversation, openStartedSession: opened.started, scheduleReview: opened.schedule }));

import { ActivityBar } from './ActivityBar';
import { CostSection } from './CostSection';
import { ReviewButton } from './ReviewButton';
import { ReviewsSection, SignalsSection } from './SignalsSection';
import { TOP, ToolsSection } from './ToolsSection';
import { WeekChart } from './WeekChart';

let restore: () => void = () => undefined;
const reviewActivity = vi.fn();
beforeEach(() => {
  opened.conversation.mockReset();
  opened.started.mockReset();
  reviewActivity.mockReset().mockResolvedValue({ sessionId: 'new1' });
  restore = installApi({ reviewActivity });
});
afterEach(() => restore());

describe('ReviewButton', () => {
  test('starts the review and shows the session it started', async () => {
    render(<ReviewButton project={makeProject()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review the sessions' }));
    expect(screen.getByRole('button', { name: 'Starting...' })).toBeDisabled();
    await waitFor(() => expect(opened.started).toHaveBeenCalledWith('new1'));
    expect(reviewActivity).toHaveBeenCalledWith('p1');
    expect(screen.getByRole('button', { name: 'Review the sessions' })).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a review that could not start says why, beside the button, and a new press clears it', async () => {
    reviewActivity.mockResolvedValueOnce({ error: 'Nothing to review yet.' }).mockRejectedValueOnce(new Error('The launcher is gone.'));
    render(<ReviewButton project={makeProject()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review the sessions' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Nothing to review yet.'));
    fireEvent.click(screen.getByRole('button', { name: 'Review the sessions' }));
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('The launcher is gone.'));
    expect(opened.started).not.toHaveBeenCalled();
  });

  test('"Schedule..." opens the dialog of a scheduled task for the project', () => {
    const project = makeProject();
    render(<ReviewButton project={project} />);
    fireEvent.click(screen.getByRole('button', { name: 'Schedule...' }));
    expect(opened.schedule).toHaveBeenCalledWith(project);
    expect(reviewActivity).not.toHaveBeenCalled();
  });

  test('says so where there is no activity', async () => {
    restore();
    restore = installApi({});
    render(<ReviewButton project={makeProject()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Review the sessions' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/not available/));
  });
});

describe('ActivityBar', () => {
  test('the period, the totals and the review', () => {
    const onPeriod = vi.fn();
    render(<ActivityBar project={makeProject()} overview={makeOverview()} period="month" onPeriod={onPeriod} refreshing={false} />);
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(onPeriod).toHaveBeenCalledWith('week');
    expect(document.querySelector('.ac-totals')?.textContent).toMatch(/^2 sessions · 20 actions/);
    expect(document.querySelector('.ac-totals')).not.toHaveClass('is-stale');
    expect(screen.getByRole('button', { name: 'Review the sessions' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('the history button opens the dialog that downloads it', async () => {
    restore();
    restore = installApi({ reviewActivity, getActivitySettings: vi.fn().mockResolvedValue(ALL_ON) });
    render(<ActivityBar project={makeProject()} overview={makeOverview()} period="month" onPeriod={vi.fn()} refreshing={false} />);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Download the history…' }));
    });
    const dialog = await screen.findByRole('dialog', { name: 'Download the history' });
    act(() => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('a quiet line while the past is being read; no review where it is off; stale totals while the new ones come', () => {
    const overview = makeOverview({ progress: { done: 1200, total: 3400 }, settings: { ...ALL_ON, review: false } });
    render(<ActivityBar project={makeProject()} overview={overview} period="all" onPeriod={vi.fn()} refreshing />);
    expect(screen.getByRole('status').textContent).toBe('Reading past sessions: 1,200 of 3,400 transcripts');
    expect(screen.queryByRole('button', { name: 'Review the sessions' })).toBeNull();
    expect(document.querySelector('.ac-totals')).toHaveClass('is-stale');
  });
});

describe('SignalsSection and ReviewsSection', () => {
  test('a signal says what it is about and what was seen, and a press picks it', () => {
    const onPick = vi.fn();
    const signals = [makeSignal(), makeSignal({ kind: 'failing-tool', subject: 'mcp__plugin_a_srv__find', count: 20, sessions: 3, errors: 5 })];
    render(<SignalsSection signals={signals} onPick={onPick} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    expect(within(must(buttons[0])).getByText('npm run build')).toBeInTheDocument();
    expect(within(must(buttons[0])).getByText(/run 9 times in 4 sessions/)).toBeInTheDocument();
    expect(within(must(buttons[1])).getByText('srv: find')).toBeInTheDocument();
    fireEvent.click(must(buttons[1]));
    expect(onPick).toHaveBeenCalledWith(signals[1]);
  });

  test('no signal says so', () => {
    render(<SignalsSection signals={[]} onPick={vi.fn()} />);
    expect(screen.getByText(/nothing comes back often enough/)).toBeInTheDocument();
  });

  test('a review: when, how many sessions it read, its todos with their state, and the way into its session', () => {
    const reviews = [makeReview(), makeReview({ id: 'r2', sessions: 1, todos: [] })];
    render(<ReviewsSection reviews={reviews} />);
    expect(screen.getAllByText('Dec 17, 09:00', { selector: 'b' })).toHaveLength(2);
    expect(screen.getByText('5 sessions read')).toBeInTheDocument();
    expect(screen.getByText('1 session read')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Open' }).parentElement?.textContent).toContain('Add a script for the build');
    expect(screen.getByRole('img', { name: 'Done' }).parentElement).toHaveClass('is-done');
    expect(screen.getByText('It proposed no todo.')).toBeInTheDocument();
    fireEvent.click(must(screen.getAllByRole('button', { name: 'Open the conversation' })[0]));
    expect(opened.conversation).toHaveBeenCalledWith('rs1', 'Review of Dec 17, 09:00');
  });

  test('no review says so', () => {
    render(<ReviewsSection reviews={[]} />);
    expect(screen.getByText(/None yet/)).toBeInTheDocument();
  });
});

describe('CostSection and WeekChart', () => {
  test('the models in a table with a total, and the weeks as bars', () => {
    const usage = [makeUsage(), makeUsage({ model: 'model-b', costUsd: 0.004, responses: 8, input: 5 })];
    render(<CostSection usage={usage} weeks={[makeWeek(), makeWeek({ week: '2026-12-21', costUsd: 4 })]} />);
    expect(screen.getByText(/not what your plan costs/)).toBeInTheDocument();
    expect(screen.queryByText(/not known/)).toBeNull();
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(4);
    expect(within(must(rows[1])).getByText('model-a')).toBeInTheDocument();
    expect(within(must(rows[1])).getByText('42')).toBeInTheDocument();
    expect(within(must(rows[1])).getByText('$1.50')).toBeInTheDocument();
    expect(within(must(rows[2])).getByText('< $0.01')).toBeInTheDocument();
    expect(within(must(rows[3])).getByText(/tokens in 50 answers/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Tokens by week: 2 weeks, the highest \$4\.00/ })).toBeInTheDocument();
    expect(document.querySelectorAll('.ac-chart-bar')).toHaveLength(2);
  });

  test('a price that is not known says so and is left out of the totals; one model has no total row', () => {
    const { rerender } = render(<CostSection usage={[makeUsage({ costUsd: null })]} weeks={[]} />);
    expect(screen.getByText(/A model whose price is not known is not counted/)).toBeInTheDocument();
    expect(screen.getByText('not known', { selector: 'td' })).toHaveClass('ac-unknown');
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(document.querySelector('.ac-chart')).toBeNull();
    rerender(<CostSection usage={[makeUsage(), makeUsage({ model: 'm2', costUsd: null })]} weeks={[]} />);
    expect(screen.getByText(/and more/)).toBeInTheDocument();
  });

  test('the bars are as tall as the tokens while no price is known, and a few labels are written', () => {
    const weeks = Array.from({ length: 20 }, (_, index) => makeWeek({ week: `2026-0${(index % 9) + 1}-01`, costUsd: 0, input: index === 0 ? 0 : 100 * index, output: 0, cacheRead: 0, cacheWrite: 0 }));
    render(<WeekChart weeks={weeks} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Tokens by week: 20 weeks, the highest 1.9 k tokens');
    expect(screen.getByText(/^Tokens by week · 20 weeks/)).toBeInTheDocument();
    const bars = [...document.querySelectorAll<HTMLElement>('.ac-chart-bar')];
    expect(bars[0]?.style.height).toBe('0%');
    expect(bars[19]?.style.height).toBe('100%');
    expect(bars[1]?.style.height).toBe('5.263157894736842%');
    expect([...document.querySelectorAll('.ac-chart-label')].filter((one) => one.textContent !== '')).toHaveLength(7);
    expect(document.querySelector('.ac-chart-col')?.getAttribute('title')).toContain('Week of Jan 1');
  });

  test('a single week and a tiny bar', () => {
    render(<WeekChart weeks={[makeWeek({ costUsd: 1 }), makeWeek({ week: '2026-12-21', costUsd: 0.001 })]} />);
    const bars = [...document.querySelectorAll<HTMLElement>('.ac-chart-bar')];
    expect(bars[1]?.style.height).toBe('2%');
    expect(screen.getByText(/^Cost by week, at the prices of the API/)).toBeInTheDocument();
  });

  test('a week with a model of no known price says its cost is more, and one with nothing else that it is not known', () => {
    render(<WeekChart weeks={[makeWeek({ costUsd: 0.4, unpriced: 3 }), makeWeek({ week: '2026-12-21', costUsd: 0, unpriced: 1 })]} />);
    const titles = [...document.querySelectorAll('.ac-chart-col')].map((one) => one.getAttribute('title')?.split('\n')[2]);
    expect(titles).toEqual(['$0.40 and more', 'not known']);
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Tokens by week: 2 weeks, the highest $0.40, without the models whose price is not known');
    expect(document.querySelector<HTMLElement>('.ac-chart-bar')?.style.height).toBe('100%');
  });

  test('weeks with nothing at all have no bar', () => {
    render(<WeekChart weeks={[makeWeek({ costUsd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 })]} />);
    expect(document.querySelector<HTMLElement>('.ac-chart-bar')?.style.height).toBe('0%');
  });

  test('one week is "1 week"', () => {
    render(<WeekChart weeks={[makeWeek()]} />);
    expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/1 week,/);
  });
});

describe('ToolsSection', () => {
  const tools = Array.from({ length: TOP + 2 }, (_, index) => ({ tool: index === 0 ? 'mcp__plugin_a_srv__find' : `Tool${index}`, count: 100 - index, errors: index === 1 ? 10 : 0 }));
  const commands = Array.from({ length: TOP + 1 }, (_, index) => ({ target: `npm run task${index}`, count: 9 - index, errors: index === 0 ? 3 : 0, sessions: 2 }));

  test('tools with their calls and error rate; a press picks the tool', () => {
    const onTool = vi.fn();
    render(<ToolsSection showOutput={false} tools={tools} commands={[]} onTool={onTool} onCommand={vi.fn()} />);
    const list = must(screen.getByRole('heading', { name: 'Tools most used' }).closest<HTMLElement>('section'));
    expect(
      within(list)
        .getAllByRole('button')
        .filter((one) => one.className === 'ac-row'),
    ).toHaveLength(TOP);
    expect(within(list).getByText('srv: find')).toBeInTheDocument();
    expect(within(list).getByText('10%')).toHaveClass('is-error');
    fireEvent.click(within(list).getByText('srv: find'));
    expect(onTool).toHaveBeenCalledWith('mcp__plugin_a_srv__find');
    fireEvent.click(within(list).getByRole('button', { name: `Show all ${tools.length}` }));
    expect(
      within(list)
        .getAllByRole('button')
        .filter((one) => one.className === 'ac-row'),
    ).toHaveLength(tools.length);
    fireEvent.click(within(list).getByRole('button', { name: 'Show fewer' }));
    expect(
      within(list)
        .getAllByRole('button')
        .filter((one) => one.className === 'ac-row'),
    ).toHaveLength(TOP);
    expect(screen.getByText('No command was run more than once.')).toBeInTheDocument();
  });

  test('the output of each tool, a dash where it is not known, and no column when the project keeps none', () => {
    const rows = [
      { tool: 'Read', count: 2, errors: 0, outputChars: 142_300 },
      { tool: 'Old', count: 1, errors: 0 },
    ];
    const { rerender } = render(<ToolsSection tools={rows} showOutput commands={[]} onTool={vi.fn()} onCommand={vi.fn()} />);
    expect(screen.getByText('142 k chars')).toBeInTheDocument();
    expect(screen.getByText('\u2014')).toBeInTheDocument();
    rerender(<ToolsSection tools={rows} showOutput={false} commands={[]} onTool={vi.fn()} onCommand={vi.fn()} />);
    expect(screen.queryByText('142 k chars')).toBeNull();
  });

  test('commands that come back, and a press picks the command; no tool says so', () => {
    const onCommand = vi.fn();
    const { rerender } = render(<ToolsSection showOutput={false} tools={[]} commands={commands} onTool={vi.fn()} onCommand={onCommand} />);
    expect(screen.getByText('No tool was used in this period.')).toBeInTheDocument();
    expect(screen.getByText('9 times')).toBeInTheDocument();
    expect(screen.getAllByText('2 sessions')).toHaveLength(TOP);
    expect(screen.getByText('33%')).toHaveClass('is-error');
    fireEvent.click(screen.getByText('npm run task0'));
    expect(onCommand).toHaveBeenCalledWith('npm run task0');
    expect(screen.getByRole('button', { name: `Show all ${commands.length}` })).toBeInTheDocument();
    rerender(<ToolsSection showOutput={false} tools={[]} commands={commands.slice(0, 2)} onTool={vi.fn()} onCommand={onCommand} />);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });
});
