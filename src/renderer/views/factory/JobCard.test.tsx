// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { JobCard } from './JobCard';
import { makeItem, makeJob } from './factory.scenarios';
import { must } from '../../../../testing/must';

describe('JobCard', () => {
  test('a job whose runs are not measured says so instead of $0', () => {
    const job = makeJob({ runs: [{ stage: 'build', provider: 'codex', model: 'm', costUsd: 0, costNotMeasured: true, at: '2026-12-18T10:00:00.000Z' }] });
    const { container } = render(<JobCard job={job} onOpen={() => undefined} />);
    expect(container.querySelector('.fx-card-cost')?.textContent).toBe('not measured');
  });

  test('a plain job: title, source, stage, cost and age, with no chips, risk or round', () => {
    const { container } = render(<JobCard job={makeJob()} onOpen={() => undefined} />);
    expect(container.querySelector('.fx-card-title')?.textContent).toBe('Export CSV');
    expect(container.querySelector('.fx-card-source')?.textContent).toBe('Todo');
    expect(container.querySelector('.fx-card-stage')?.textContent).toBe('Build');
    expect(container.querySelector('.fx-card-cost')?.textContent).toBe('$0');
    expect(container.querySelector('.fx-card-age')?.textContent).toBeTruthy();
    for (const absent of ['.fx-card-risk', '.fx-card-round', '.fx-card-chips', '.fx-card-pr', '.fx-card-active-mark']) expect(container.querySelector(absent)).toBeNull();
    expect(container.querySelector('.fx-card-active')).toBeNull();
  });

  test('an issue with everything: number, risk, round, gate, reviews, PR and the active marker', () => {
    const job = makeJob({
      item: makeItem({ source: 'issue', id: '14', title: 'Dark mode' }),
      stage: 'review',
      risk: 'high',
      round: 2,
      roundLimit: 3,
      gate: 'PASS',
      reviewers: { code: 'opus', ux: 'sonnet' },
      reviews: { code: 'PASS' },
      costUsd: 0.42,
      pr: { number: 9, url: 'https://example.test/pr/9' },
      active: true,
    });
    const { container } = render(<JobCard job={job} onOpen={() => undefined} />);
    expect(container.querySelector('.fx-card-source')?.textContent).toBe('Issue #14');
    expect(container.querySelector('.fx-card-risk')?.textContent).toBe('Risk high');
    expect(container.querySelector('.fx-card-round')?.textContent).toBe('Round 2/3');
    expect([...container.querySelectorAll('.fx-chip')].map((chip) => chip.textContent)).toEqual(['Gate PASS', 'code PASS', 'ux pending']);
    expect(container.querySelector('.fx-card-cost')?.textContent).toBe('$0.42');
    expect(container.querySelector('.fx-card-active-mark')?.textContent).toBe('Active');
    expect(container.querySelector('.fx-card-active')).not.toBeNull();
    const link = screen.getByRole('link', { name: 'PR #9' });
    expect(link).toHaveAttribute('href', 'https://example.test/pr/9');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer');
  });

  test('a failed gate alone makes the chips row', () => {
    const { container } = render(<JobCard job={makeJob({ gate: 'FAIL' })} onOpen={() => undefined} />);
    expect([...container.querySelectorAll('.fx-chip')].map((chip) => chip.textContent)).toEqual(['Gate FAIL']);
  });

  test('a click, Enter and Space open the card; other keys do not', () => {
    const onOpen = vi.fn();
    const job = makeJob();
    render(<JobCard job={job} onOpen={onOpen} />);
    const card = screen.getByRole('button');
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    expect(onOpen).toHaveBeenCalledTimes(3);
    expect(onOpen).toHaveBeenCalledWith(job);
    fireEvent.keyDown(card, { key: 'a' });
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  test('the PR link does not open the card, by click or by key', () => {
    const onOpen = vi.fn();
    render(<JobCard job={makeJob({ pr: { number: 3, url: 'https://example.test/pr/3' } })} onOpen={onOpen} />);
    const link = screen.getByRole('link');
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    fireEvent.keyDown(link, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
  });

  test('a rejected job shows its reason on one line, cut, with the whole of it as the title; other jobs show none', () => {
    const long = `${'resource-abusing software '.repeat(8)}is out of scope.\nNothing to do.`;
    const { container } = render(<JobCard job={makeJob({ stage: 'rejected', question: long })} onOpen={() => undefined} />);
    const reason = must(container.querySelector<HTMLElement>('.fx-card-reason'));
    expect(reason.textContent).toHaveLength(100);
    expect(reason.textContent.endsWith('…')).toBe(true);
    expect(reason.textContent).not.toContain('\n');
    expect(reason.getAttribute('title')).toBe(long);
    const short = render(<JobCard job={makeJob({ stage: 'rejected', question: 'Out of scope.' })} onOpen={() => undefined} />);
    expect(short.container.querySelector('.fx-card-reason')?.textContent).toBe('Out of scope.');
    expect(render(<JobCard job={makeJob({ stage: 'rejected' })} onOpen={() => undefined} />).container.querySelector('.fx-card-reason')).toBeNull();
    expect(render(<JobCard job={makeJob({ stage: 'build', question: 'Why?' })} onOpen={() => undefined} />).container.querySelector('.fx-card-reason')).toBeNull();
  });

  test('a job ready with no pull request says Branch ready, not PR ready', () => {
    const local = render(<JobCard job={makeJob({ stage: 'pr-ready' })} onOpen={() => undefined} />);
    expect(local.container.querySelector('.fx-card-stage')?.textContent).toBe('Branch ready');
    const remote = render(<JobCard job={makeJob({ stage: 'pr-ready', pr: { number: 2, url: 'https://example.test/pr/2' } })} onOpen={() => undefined} />);
    expect(remote.container.querySelector('.fx-card-stage')?.textContent).toBe('PR ready');
  });
});
