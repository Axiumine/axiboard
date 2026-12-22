// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's page drawn from its data: the head (the time it took, the runner, the re-run), the log of a step (groups, hits, marks,
// timestamps, a very long log) and the steps in each of their states.
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { unchecked } from '../../../../../testing/stand-in';
import { JobHead, JobPage, Log, Steps } from './JobPage';
import type { StepsProps } from './JobPage';
import type { JobInfo, RunInfo, StepInfo, StepLog } from './types';

afterEach(cleanup);

const NOW = new Date('2026-01-10T12:00:00Z');
const RUN: RunInfo = { id: 1, number: 1, title: 'Build', workflow: 'CI', path: '.github/workflows/ci.yml', event: 'push', status: 'completed', conclusion: 'success', sha: 'abcdef1234', url: 'https://github.example/run/1' };
const step = (number: number, patch: Partial<StepInfo> = {}): StepInfo => ({ number, name: `Step ${number}`, status: 'completed', conclusion: 'success', startedAt: '2026-01-10T11:00:00Z', completedAt: '2026-01-10T11:01:00Z', ...patch });
/** `base` with `patch` laid over it, a property the patch gives as undefined being taken away (the strict options tell absent from undefined). */
function merged<T extends object>(base: T, patch: { [K in keyof T]?: T[K] | undefined }): T {
  const out = { ...base, ...patch };
  for (const key of Object.keys(out)) {
    const held: unknown = Reflect.get(out, key);
    if (held === undefined) Reflect.deleteProperty(out, key);
  }
  return out;
}
type Loose<T> = { [K in keyof T]?: T[K] | undefined };
const job = (patch: Loose<JobInfo> = {}): JobInfo => merged<JobInfo>({
  id: 5, name: 'build', status: 'completed', conclusion: 'success', createdAt: '2026-01-10T10:59:00Z', startedAt: '2026-01-10T11:00:00Z', completedAt: '2026-01-10T11:02:00Z',
  url: 'https://github.example/job/5', sha: 'abcdef1234', labels: [], steps: [step(1)],
}, patch);

describe('JobHead', () => {
  const head = (j: JobInfo, extra: { canWrite?: boolean; run?: RunInfo | null } = {}) => {
    const onAct = vi.fn();
    render(<JobHead job={j} run={extra.run === undefined ? RUN : extra.run} canWrite={extra.canWrite ?? true} now={NOW} onAct={onAct} />);
    return onAct;
  };

  test('a finished job says how long ago and how long it took, and offers a re-run', () => {
    const onAct = head(job());
    expect(screen.getByText(/in 2m/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Re-run this job/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log options' }));
    expect(onAct).toHaveBeenCalledTimes(3);
  });

  test('a finished job with no times has nothing to say about how long it took', () => {
    head(job({ startedAt: null, completedAt: null, createdAt: null }));
    expect(screen.queryByText(/ in \d/)).toBeNull();
  });

  test('a running job says for how long it has run, or only that it runs when it has not started', () => {
    head(job({ status: 'in_progress', conclusion: null, completedAt: null }));
    expect(screen.getByText(/for 1h/)).toBeInTheDocument();
    cleanup();
    head(job({ status: 'queued', conclusion: null, startedAt: null, completedAt: null }));
    expect(screen.getByText('is queued')).toBeInTheDocument();
  });

  test.each([
    ['no write access', { canWrite: false }],
    ['a run that is still going', { run: { ...RUN, status: 'in_progress', conclusion: null } }],
    ['no run', { run: null }],
  ])('has no re-run with %s', (_name, extra) => {
    head(job(), extra);
    expect(screen.queryByRole('button', { name: /Re-run this job/ })).toBeNull();
  });

  test('has no re-run while the job itself runs', () => {
    head(job({ status: 'in_progress', conclusion: null }));
    expect(screen.queryByRole('button', { name: /Re-run this job/ })).toBeNull();
  });

  test('names the runner, its group and its labels when it has them', () => {
    head(job({ runnerName: 'box-1', runnerGroup: 'default', labels: ['self-hosted', 'gpu'] }));
    const runner = need(document.querySelector('.act-runner'), 'runner line');
    expect(runner.textContent).toContain('Runner: box-1 · default · ');
    expect(runner.textContent).toContain('self-hosted');
    expect(runner.textContent).toContain('gpu');
    cleanup();
    head(job({ runnerName: 'box-2' }));
    expect(need(document.querySelector('.act-runner'), 'runner line').textContent).toBe('Runner: box-2');
    cleanup();
    head(job());
    expect(document.querySelector('.act-runner')).toBeNull();
  });
});

describe('Log', () => {
  const noop = () => {};
  const log = (text: string, extra: Partial<React.ComponentProps<typeof Log>> = {}) => render(<Log text={text} stepKey="5/1" open={new Set()} timestamps={false} search="" onAct={noop} {...extra} />);

  test('numbers the lines and colours the marks GitHub puts on them', () => {
    const { container } = log('plain\n##[error]broken\n##[warning]careful');
    expect([...container.querySelectorAll('.act-log-num')].map(n => n.textContent)).toEqual(['1', '2', '3']);
    expect(container.querySelector('.act-log--error')).not.toBeNull();
    expect(container.querySelector('.act-log--warning')).not.toBeNull();
  });

  test('a group is folded, and opens on its lines when it is open or when a search hits inside it', () => {
    const text = '##[group]Setup\ninner line\n##[endgroup]\nafter';
    const folded = log(text);
    expect(folded.container.querySelector('.act-log--group')).not.toHaveClass('is-open');
    expect(screen.queryByText('inner line')).toBeNull();
    cleanup();
    log(text, { open: new Set([0]) });
    expect(document.querySelector('.act-log--group')).toHaveClass('is-open');
    expect(screen.getByText('inner line')).toBeInTheDocument();
    expect(document.querySelector('.act-log--in-group')).not.toBeNull();
    cleanup();
    log(text, { search: 'INNER' });
    expect(document.querySelector('.act-log--group')).toHaveClass('is-open');
    expect(document.querySelector('.is-hit')).not.toBeNull();
    cleanup();
    const onAct = vi.fn();
    log(text, { onAct });
    fireEvent.click(need(document.querySelector('.act-log--group'), 'group line'));
    expect(onAct).toHaveBeenCalledTimes(1);
  });

  test('marks the words of the search, with the text before, between and after them, and none for a plain search miss', () => {
    log('before needle middle NEEDLE after', { search: 'needle' });
    const marks = [...document.querySelectorAll('mark.act-hit')];
    expect(marks.map(m => m.textContent)).toEqual(['needle', 'NEEDLE']);
    expect(need(document.querySelector('.act-log-text'), 'text').textContent).toBe('before needle middle NEEDLE after');
    cleanup();
    log('needle first', { search: 'needle' });
    expect(need(document.querySelector('.act-log-text'), 'text').firstElementChild?.tagName).toBe('MARK');
    cleanup();
    log('x (y) [z]', { search: '(y)' });
    expect(document.querySelectorAll('mark.act-hit')).toHaveLength(1);
    cleanup();
    log('ends with needle', { search: 'needle' });
    expect(need(document.querySelector('.act-log-text'), 'text').lastElementChild?.tagName).toBe('MARK');
    cleanup();
    log('no match here', { search: 'zzz' });
    expect(document.querySelectorAll('mark.act-hit')).toHaveLength(0);
  });

  test('shows the time of each line when asked', () => {
    log('2026-01-10T11:22:33.1234567Z with time\nwithout time', { timestamps: true });
    const times = [...document.querySelectorAll('.act-log-time')];
    expect(times).toHaveLength(2);
    expect(times.at(0)?.getAttribute('title')).toBe('2026-01-10T11:22:33.1234567Z');
    expect(times.at(1)?.getAttribute('title')).toBe('');
    expect(times.at(1)?.textContent).toBe('');
  });

  test('of a very long log it shows the end, and says how much was left out', () => {
    const lines = Array.from({ length: 4010 }, (_, i) => `line ${i + 1}`).join('\n');
    log(lines);
    expect(screen.getByText('The first 10 lines are left out. Download the log for all of it.', { exact: false })).toBeInTheDocument();
    expect(document.querySelectorAll('.act-log-line')).toHaveLength(4000);
    expect(screen.queryByText('line 10')).toBeNull();
    expect(screen.getByText('line 4010')).toBeInTheDocument();
    // 4,000 lines in jsdom under coverage: CI has taken 4.2 s of the default 5 s.
  }, 30_000);
});

describe('Steps', () => {
  const stepsProps = (j: JobInfo, extra: Partial<StepsProps> = {}): StepsProps => ({
    job: j, open: new Set(), logs: new Map<string, StepLog>(), folded: new Map(), timestamps: false, search: '', now: NOW, onAct: vi.fn(), ...extra,
  });

  test.each([
    ['skipped', { status: 'completed', conclusion: 'skipped' }, 'This job was skipped: it ran no steps.'],
    ['not started', { status: 'queued', conclusion: null }, 'This job has not started its steps yet.'],
    ['done', { status: 'completed', conclusion: 'success' }, 'This job has no steps.'],
  ])('a job with no steps that is %s says so', (_name, state, words) => {
    render(<Steps {...stepsProps(job({ ...state, steps: [] }))} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  test('a job whose steps are missing altogether says it has none', () => {
    render(<Steps {...stepsProps(job({ steps: undefined }))} />);
    expect(screen.getByText('This job has no steps.')).toBeInTheDocument();
  });

  test('a closed step shows its name and how long it took, and a click on it asks the tab', () => {
    const props = stepsProps(job({ steps: [step(1), step(2, { startedAt: null, completedAt: null })] }));
    render(<Steps {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Step 1/ }));
    expect(props.onAct).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Step 1/ })).toHaveAttribute('aria-expanded', 'false');
  });

  test('an open step still running gives its log only when it has finished, and offers to follow it live', () => {
    const running = step(1, { status: 'in_progress', conclusion: null, completedAt: null });
    render(<Steps {...stepsProps(job({ status: 'in_progress', conclusion: null, steps: [running] }), { open: new Set([1]) })} />);
    expect(screen.getByText('This step is running. GitHub gives its log once it has finished.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Follow live on GitHub' })).toBeInTheDocument();
    cleanup();
    render(<Steps {...stepsProps(job({ status: 'in_progress', conclusion: null, url: undefined, steps: [running] }), { open: new Set([1]) })} />);
    expect(screen.queryByRole('button', { name: 'Follow live on GitHub' })).toBeNull();
    cleanup();
    render(<Steps {...stepsProps(job({ steps: [step(1, { status: 'queued', conclusion: null })] }), { open: new Set([1]) })} />);
    expect(screen.getByText(/has not started/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Follow live on GitHub' })).toBeNull();
  });

  test('an open finished step reads its log, shows it, or says why it cannot', () => {
    const base = job({ steps: [step(1)] });
    const keyOf = '5/1';
    const open = new Set([1]);
    render(<Steps {...stepsProps(base, { open })} />);
    expect(screen.getByText('Reading the log…')).toBeInTheDocument();
    cleanup();
    render(<Steps {...stepsProps(base, { open, logs: new Map([[keyOf, { loading: true }]]) })} />);
    expect(screen.getByText('Reading the log…')).toBeInTheDocument();
    cleanup();
    render(<Steps {...stepsProps(base, { open, logs: new Map([[keyOf, { error: 'Not found', pending: false }]]) })} />);
    expect(screen.getByText(/Not found/)).toBeInTheDocument();
    cleanup();
    const onAct = vi.fn();
    render(<Steps {...stepsProps(job({ status: 'in_progress', conclusion: null, steps: [step(1)] }), { open, onAct, logs: new Map([[keyOf, { error: 'ignored', pending: true }]]) })} />);
    expect(screen.getByText(/does not have this step's log yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onAct).toHaveBeenCalledTimes(1);
    cleanup();
    render(<Steps {...stepsProps(job({ status: 'completed', steps: [step(1)] }), { open, logs: new Map([[keyOf, { error: 'ignored', pending: true }]]) })} />);
    expect(screen.getByText(/the run's logs were deleted/)).toBeInTheDocument();
  });

  test('a log that was read is shown, with a note when only its end was kept, and with the folds of its step', () => {
    const open = new Set([1]);
    const text = '##[group]Setup\ninside\n##[endgroup]';
    const props = stepsProps(job(), { open, logs: new Map([['5/1', { text, truncated: true }]]), folded: new Map([['5/1', new Set([0])]]) });
    render(<Steps {...props} />);
    expect(screen.getByText('Only the end of the log is shown.')).toBeInTheDocument();
    expect(screen.getByText('inside')).toBeInTheDocument();
    cleanup();
    render(<Steps {...stepsProps(job(), { open, logs: new Map([['5/1', { text: 'plain', truncated: false }]]) })} />);
    expect(screen.queryByText('Only the end of the log is shown.')).toBeNull();
    expect(screen.getByText('plain')).toBeInTheDocument();
  });
});

describe('JobPage', () => {
  const page = (extra: Partial<React.ComponentProps<typeof JobPage>> = {}) => {
    const searchRef = React.createRef<HTMLInputElement>();
    const props: React.ComponentProps<typeof JobPage> = {
      ...{ job: job(), open: new Set<number>(), logs: new Map<string, StepLog>(), folded: new Map<string, Set<number>>(), timestamps: false, search: 'first', now: NOW, onAct: vi.fn() },
      run: RUN, canWrite: true, jobAnnotations: [], searchRef, onSearchText: vi.fn(), onSearchKey: vi.fn(), hitsLabel: '2 hits', ...extra,
    };
    render(<JobPage {...props} />);
    return props;
  };

  test('draws the head, the search box with what was typed, the hits and the steps', () => {
    const props = page();
    const box = screen.getByRole<HTMLInputElement>('searchbox');
    expect(box.defaultValue).toBe('first');
    fireEvent.change(box, { target: { value: 'next' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(props.onSearchText).toHaveBeenCalledWith('next');
    expect(props.onSearchKey).toHaveBeenCalledTimes(1);
    expect(screen.getByText('2 hits')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'build' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Step 1/ })).toBeInTheDocument();
  });

  test('a job with annotations lists them, and one with none (or undefined) lists nothing', () => {
    page({ jobAnnotations: [{ level: 'failure', message: 'It broke', title: 'Test', path: 'a.ts', startLine: 3 }] });
    expect(screen.getByText(/It broke/)).toBeInTheDocument();
    cleanup();
    page({ jobAnnotations: unchecked<React.ComponentProps<typeof JobPage>['jobAnnotations']>(undefined) });
    expect(screen.queryByText(/It broke/)).toBeNull();
  });
});
