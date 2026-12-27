// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { makeItem, makeJob, NOW } from './factory.scenarios';
import { GanttView, LiveGantt } from './GanttView';

const at = (minutesAgo: number): string => new Date(NOW - minutesAgo * 60000).toISOString();

const running = makeJob({
  id: 'run',
  stage: 'build',
  createdAt: at(60),
  item: makeItem({ key: 'todo:r', title: 'Running job' }),
  stages: [
    { stage: 'queued', startedAt: at(60), endedAt: at(30) },
    { stage: 'build', startedAt: at(30) },
  ],
});
const over = makeJob({ id: 'over', stage: 'merged', createdAt: at(90), endedAt: at(70), item: makeItem({ key: 'todo:o', title: 'Merged job' }), stages: [{ stage: 'queued', startedAt: at(90), endedAt: at(70) }] });

afterEach(() => vi.useRealTimers());

describe('GanttView', () => {
  test('no jobs: a short message and no rows', () => {
    const { container } = render(<GanttView jobs={[]} now={NOW} onOpen={() => undefined} />);
    expect(container.textContent).toBe('No jobs yet. Choose work with Run the queue.');
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  test('a row for each job, the running ones first, with its title and its stage', () => {
    render(<GanttView jobs={[over, running]} now={NOW} onOpen={() => undefined} />);
    const rows = screen.getAllByRole('button');
    expect(rows.map((row) => row.querySelector('.fx-gantt-title')?.textContent)).toEqual(['Running job', 'Merged job']);
    expect(rows.map((row) => row.querySelector('.fx-gantt-stage')?.textContent)).toEqual(['Build', 'Merged']);
    expect(rows[1]?.classList.contains('fx-gantt-row-over')).toBe(true);
    expect(rows[0]?.classList.contains('fx-gantt-row-over')).toBe(false);
  });

  test('the bars are placed on the axis and the planned stages follow in slots', () => {
    const { container } = render(<GanttView jobs={[running]} now={NOW} onOpen={() => undefined} />);
    const bars = [...container.querySelectorAll<HTMLElement>('.fx-gantt-row .fx-gantt-bar')];
    expect(bars.map((bar) => bar.textContent)).toEqual(['Queued', 'Build', 'Gate', 'Review', 'Approve', 'PR ready']);
    expect(bars.map((bar) => bar.className)).toEqual([
      'fx-gantt-bar fx-gantt-bar-done fx-gantt-st-queued',
      'fx-gantt-bar fx-gantt-bar-running fx-gantt-st-build',
      'fx-gantt-bar fx-gantt-bar-planned fx-gantt-st-gate',
      'fx-gantt-bar fx-gantt-bar-planned fx-gantt-st-review',
      'fx-gantt-bar fx-gantt-bar-planned fx-gantt-st-approve',
      'fx-gantt-bar fx-gantt-bar-planned fx-gantt-st-pr-ready',
    ]);
    expect(bars[0]?.style.getPropertyValue('--fx-from')).toBe('0');
    expect(bars[0]?.style.getPropertyValue('--fx-span')).toBe('0.5');
    expect(bars[1]?.style.getPropertyValue('--fx-from')).toBe('0.5');
    expect(bars[1]?.title).toBe('Build: 30m so far');
    expect(bars.slice(2).map((bar) => bar.style.getPropertyValue('--fx-slot-at'))).toEqual(['0', '1', '2', '3']);
  });

  test('a bar too narrow for its name is drawn without it and keeps the name and the time as its title and label', () => {
    const quick = makeJob({
      id: 'quick',
      stage: 'build',
      createdAt: at(60),
      stages: [
        { stage: 'queued', startedAt: at(60), endedAt: at(59.9) },
        { stage: 'build', startedAt: at(59.9) },
      ],
    });
    const { container } = render(<GanttView jobs={[quick]} now={NOW} onOpen={() => undefined} />);
    const first = container.querySelector<HTMLElement>('.fx-gantt-bar-done');
    expect(first?.textContent).toBe('');
    expect(first?.title).toBe('Queued: under 1m');
    expect(first?.getAttribute('aria-label')).toBe('Queued: under 1m');
  });

  test('the axis tells how long ago each mark is', () => {
    const { container } = render(<GanttView jobs={[running]} now={NOW} onOpen={() => undefined} />);
    expect([...container.querySelectorAll('.fx-gantt-tick')].map((tick) => tick.textContent)).toEqual(['1h ago', '45m ago', '30m ago', '15m ago', 'now']);
  });

  test('the planned stages get the room the longest row needs, and none when no job has a stage left', () => {
    const { container, rerender } = render(<GanttView jobs={[running]} now={NOW} onOpen={() => undefined} />);
    const slots = (): string | undefined => container.querySelector<HTMLElement>('.fx-gantt')?.style.getPropertyValue('--fx-slots');
    expect(slots()).toBe('4');
    rerender(<GanttView jobs={[over]} now={NOW} onOpen={() => undefined} />);
    expect(slots()).toBe('0');
  });

  test('a row opens its job', () => {
    const onOpen = vi.fn();
    render(<GanttView jobs={[running]} now={NOW} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledWith(running);
  });
});

describe('LiveGantt', () => {
  test('is drawn again as time goes by, so the running bar grows', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { container } = render(<LiveGantt jobs={[running]} onOpen={() => undefined} />);
    const build = (): string => container.querySelector<HTMLElement>('.fx-gantt-bar-running')?.title ?? '';
    expect(build()).toBe('Build: 30m so far');
    act(() => {
      vi.advanceTimersByTime(30 * 60 * 1000);
    });
    expect(build()).toBe('Build: 1h so far');
  });
});
