// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { makeJob } from './factory.scenarios';
import { runCostText } from '../../../../shared/src/factory-board-model';
import { JobRuns, runsOf } from './JobRuns';
import type { StageRunRecord } from '../../../common/factory/types';

const run = (over: Partial<StageRunRecord> = {}): StageRunRecord => ({ stage: 'spec', provider: 'claude', model: 'opus', costUsd: 0.42, at: '2026-12-18T10:00:00.000Z', ...over });
const withRuns = (runs: StageRunRecord[]) => ({ ...makeJob(), runs });

describe('the runs of a job', () => {
  test('are none for a job that holds none', () => {
    expect(runsOf(makeJob())).toEqual([]);
    const { container } = render(<JobRuns job={makeJob()} />);
    expect(container.innerHTML).toBe('');
  });

  test('list the stage, provider, model and cost of each', () => {
    render(<JobRuns job={withRuns([run(), run({ stage: 'build', provider: 'codex', model: 'gpt-5.5', costUsd: 0.004, at: '2026-12-18T11:00:00.000Z' })])} />);
    const rows = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['spec', 'Claude Code', 'opus', '$0.42'],
      ['build', 'Codex', 'gpt-5.5', '<$0.01'],
    ]);
    expect(screen.getByRole('region', { name: 'Runs' })).toBeInTheDocument();
  });

  test('give the whole model as the title of its cell, which is cut when it is long', () => {
    const model = 'openrouter/some-lab/a-model-with-a-very-long-name-v2:free';
    render(<JobRuns job={withRuns([run({ model })])} />);
    expect(screen.getByRole('cell', { name: model })).toHaveAttribute('title', model);
  });

  test('say not measured, never $0, for a run of a provider that reports no cost, with its tokens when they are known', () => {
    expect(runCostText(run({ provider: 'codex', costUsd: 0, costNotMeasured: true }))).toBe('not measured');
    expect(runCostText(run({ provider: 'codex', costUsd: 0, costNotMeasured: true, tokens: { input: 1200, output: 300 } }))).toBe('not measured (1.2k in, 300 out)');
    render(<JobRuns job={withRuns([run({ stage: 'build', provider: 'codex', model: 'gpt-5.5', costUsd: 0, costNotMeasured: true, tokens: { input: 2_500_000, output: 12_000 } })])} />);
    expect(screen.getByRole('cell', { name: 'not measured (2.5M in, 12k out)' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('$0');
  });

  test('say estimate for a cost that was worked out, not billed', () => {
    expect(runCostText(run({ costEstimated: true }))).toBe('$0.42 (estimate)');
    expect(runCostText(run({ costEstimated: false }))).toBe('$0.42');
    expect(runCostText(run({ costUsd: 0, costEstimated: true }))).toBe('$0 (estimate)');
  });
});
