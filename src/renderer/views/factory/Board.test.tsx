// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { Board } from './Board';
import { makeItem, makeJob } from './factory.scenarios';

describe('Board', () => {
  test('no jobs: a short message and no columns', () => {
    const { container } = render(<Board jobs={[]} onOpen={() => undefined} />);
    expect(container.textContent).toBe('No jobs yet. Choose work with Run the queue.');
    expect(container.querySelector('.fx-column')).toBeNull();
  });

  test('every column has its header and count; an empty one shows nothing else', () => {
    const jobs = [
      makeJob({ id: 'a', stage: 'queued' }),
      makeJob({ id: 'b', stage: 'build', item: makeItem({ title: 'Second' }) }),
      makeJob({ id: 'c', stage: 'gate', item: makeItem({ title: 'Third' }) }),
      makeJob({ id: 'd', stage: 'needs-human' }),
    ];
    const { container } = render(<Board jobs={jobs} onOpen={() => undefined} />);
    expect([...container.querySelectorAll('.fx-column-name')].map(name => name.textContent)).toEqual(['Queued', 'Intake', 'Spec', 'Build', 'Review', 'PR ready', 'Done']);
    expect([...container.querySelectorAll('.fx-column-count')].map(count => count.textContent)).toEqual(['1', '0', '0', '2', '0', '0', '0']);
    const intake = screen.getByRole('region', { name: 'Intake' });
    expect(intake.children).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'Build' })).getAllByRole('button')).toHaveLength(2);
    expect(container.querySelectorAll('.fx-card')).toHaveLength(3);
  });

  test('the ready column is called Branch ready when its jobs have no pull request', () => {
    const { container } = render(<Board jobs={[makeJob({ id: 'a', stage: 'pr-ready' })]} onOpen={() => undefined} />);
    expect([...container.querySelectorAll('.fx-column-name')].map(name => name.textContent)).toContain('Branch ready');
    expect(screen.getByRole('region', { name: 'Branch ready' })).toBeInTheDocument();
  });

  test('a card says why its job waits when it is told, and says nothing otherwise', () => {
    const job = makeJob({ id: 'a', stage: 'queued' });
    const { container, rerender } = render(<Board jobs={[job]} onOpen={() => undefined} waiting={() => 'Waiting: the daily limit of 10 jobs is reached'} />);
    expect(container.querySelector('.fx-card-wait')?.textContent).toBe('Waiting: the daily limit of 10 jobs is reached');
    rerender(<Board jobs={[job]} onOpen={() => undefined} waiting={() => null} />);
    expect(container.querySelector('.fx-card-wait')).toBeNull();
    rerender(<Board jobs={[job]} onOpen={() => undefined} />);
    expect(container.querySelector('.fx-card-wait')).toBeNull();
  });

  test('a card opens its job', () => {
    const onOpen = vi.fn();
    const job = makeJob({ id: 'a', stage: 'review' });
    render(<Board jobs={[job]} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onOpen).toHaveBeenCalledWith(job);
  });
});
