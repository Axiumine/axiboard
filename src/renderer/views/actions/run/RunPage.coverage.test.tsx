// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A run's page drawn from its data: the head and its copy button, what the run waits for, the graph of its jobs and its lines,
// the annotations, the artifacts and the Usage tab.
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { partly, unchecked } from '../../../../../testing/stand-in';
import type { WindowApi } from '../../../../common/ipc/types';
import { AM } from './format';
import { Annotations, Artifacts, GraphBody, LinkTools, RunHead, RunPage, Usage, Waits, fitZoom } from './RunPage';
import type { Annotation, AnnotationEntry, Artifact, JobInfo, RunAnswer, RunInfo } from './types';
import { merged } from '../../../../../testing/merged';
import type { Loose } from '../../../../../testing/merged';

const NOW = new Date('2026-01-10T12:00:00Z');

const RUN: RunInfo = {
  id: 1,
  number: 7,
  title: 'Fix the build',
  workflow: 'CI',
  path: '.github/workflows/ci.yml',
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  branch: 'main',
  sha: 'abcdef1234567890',
  actor: 'dev-one',
  createdAt: '2026-01-10T10:00:00Z',
  startedAt: '2026-01-10T10:00:00Z',
  updatedAt: '2026-01-10T10:05:00Z',
  url: 'https://github.example/run/1',
};
const job = (id: number, name: string, patch: Partial<JobInfo> = {}): JobInfo => ({
  id,
  name,
  status: 'completed',
  conclusion: 'success',
  startedAt: '2026-01-10T10:00:00Z',
  completedAt: '2026-01-10T10:02:00Z',
  labels: [],
  steps: [],
  ...patch,
});
const answerOf = (patch: Loose<RunAnswer> = {}, run: Loose<RunInfo> = {}): RunAnswer => merged<RunAnswer>({ run: merged(RUN, run), jobs: [job(10, 'build')] }, patch);
const onAct = () => vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'api');
});

describe('LinkTools', () => {
  test('is nothing without an address, and four tools with one', () => {
    const none = render(<LinkTools url={undefined} label="CI" onAct={onAct()} />);
    expect(none.container.innerHTML).toBe('');
    none.unmount();
    const act2 = onAct();
    render(<LinkTools url="https://example.test/x" label="CI" onAct={act2} />);
    expect(screen.getByRole('group', { name: 'CI on GitHub' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open here' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open in a window of its own' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open in the browser' }));
    expect(act2).toHaveBeenCalledTimes(3);
  });

  test('the copy button copies the address and shows a check for a moment, again at each click', () => {
    const written: string[] = [];
    window.api = partly<WindowApi>({
      writeClipboard: (text) => {
        written.push(String(text));
        return Promise.resolve();
      },
    });
    render(<LinkTools url="https://example.test/x" label="CI" onAct={onAct()} />);
    const copy = screen.getByRole('button', { name: 'Copy the address: https://example.test/x' });
    const before = copy.innerHTML;
    fireEvent.click(copy);
    expect(written).toEqual(['https://example.test/x']);
    expect(copy.innerHTML).not.toBe(before);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    fireEvent.click(copy);
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    expect(copy.innerHTML).not.toBe(before);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(copy.innerHTML).toBe(before);
  });

  test('copying with no clipboard in the api still shows the check, and leaving early drops the timer', () => {
    const view = render(<LinkTools url="https://example.test/x" label="CI" onAct={onAct()} />);
    fireEvent.click(screen.getByRole('button', { name: /Copy the address/ }));
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('RunHead', () => {
  const head = (answer: RunAnswer, canWrite = true) => {
    const a = onAct();
    render(<RunHead answer={answer} canWrite={canWrite} onAct={a} />);
    return a;
  };

  test('names the run and its number, and offers a re-run once it is over', () => {
    const a = head(answerOf());
    expect(screen.getByRole('heading', { name: /Fix the build #7/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Re-run jobs/ }));
    fireEvent.click(screen.getByRole('button', { name: 'More actions for this run' }));
    expect(a).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: /Cancel workflow/ })).toBeNull();
    expect(screen.queryByRole('button', { name: "This run's attempts" })).toBeNull();
  });

  test("a run still going offers to cancel it, and a run without a title takes its workflow's name", () => {
    head(answerOf({}, { status: 'in_progress', conclusion: null, title: '' }));
    expect(screen.getByRole('button', { name: /Cancel workflow/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Re-run jobs/ })).toBeNull();
    expect(screen.getByRole('heading', { name: /CI #7/ })).toBeInTheDocument();
  });

  test('without write access it offers neither', () => {
    head(answerOf(), false);
    expect(screen.queryByRole('button', { name: /Re-run jobs/ })).toBeNull();
    cleanup();
    head(answerOf({}, { status: 'in_progress', conclusion: null }), false);
    expect(screen.queryByRole('button', { name: /Cancel workflow/ })).toBeNull();
  });

  test('a run with several attempts says which one is shown, from the answer or from the run', () => {
    head(answerOf({ attempts: 3, attempt: 3 }));
    expect(screen.getByRole('button', { name: /Latest #3/ })).toBeInTheDocument();
    cleanup();
    head(answerOf({ attempts: 3, attempt: 2 }));
    expect(screen.getByRole('button', { name: /Attempt #2/ })).toBeInTheDocument();
    cleanup();
    head(answerOf({ attempt: 1 }, { attempt: 2 }));
    expect(screen.getByRole('button', { name: /Attempt #1/ })).toBeInTheDocument();
  });
});

describe('Waits', () => {
  const waits = (answer: RunAnswer, canWrite = true) => {
    const a = onAct();
    render(<Waits answer={answer} canWrite={canWrite} now={NOW} onAct={a} />);
    return a;
  };

  test('a fork run waits for a maintainer, who may approve it', () => {
    const a = waits(answerOf({}, { conclusion: 'action_required' }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve and run' }));
    expect(a).toHaveBeenCalledTimes(1);
    cleanup();
    waits(answerOf({}, { conclusion: 'action_required' }), false);
    expect(screen.getByText(/needs a maintainer's approval/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve and run' })).toBeNull();
  });

  test('deployments wait for a review: one environment or several, with reviewers and a wait timer', () => {
    const one = answerOf({ pendingDeployments: [{ environment: { id: 1, name: 'prod' }, canApprove: true, reviewers: [{ name: 'ann' }, {}], waitTimer: 10, waitTimerStartedAt: '2026-01-10T11:55:00Z' }] });
    waits(one);
    expect(screen.getByText('prod needs approval to start deploying changes.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Review deployments' })).toBeInTheDocument();
    expect(screen.getByText(/reviewers: ann/)).toBeInTheDocument();
    expect(screen.getByText(/wait timer: deploys/)).toBeInTheDocument();
    cleanup();
    const many = answerOf({ pendingDeployments: [{ environment: { id: 1, name: 'prod' }, waitTimer: 5, waitTimerStartedAt: '2026-01-10T11:00:00Z' }, { environment: { id: 2, name: 'staging' } }] });
    waits(many);
    expect(screen.getByText(/2 environments need approval/)).toBeInTheDocument();
    expect(screen.getByText('You are not one of their reviewers.')).toBeInTheDocument();
    expect(screen.getByText(/wait timer done/)).toBeInTheDocument();
  });

  test('approvals and concurrency groups are listed, with the place in the queue when the run is a member', () => {
    waits(
      answerOf({
        approvals: [
          { state: 'approved', user: 'ann', environments: ['prod'], comment: 'ok' },
          { state: 'rejected', user: 'bob', environments: ['a', 'b'] },
        ],
        concurrency: [
          {
            name: 'deploy',
            members: [
              { runId: 2, position: 0 },
              { runId: 1, position: 1 },
            ],
          },
          { name: 'other', members: [{ runId: 1 }] },
          { name: 'empty' },
        ],
      }),
    );
    expect(screen.getByText(/ann/).parentElement).toHaveTextContent('approved prod: ok');
    expect(screen.getByText(/bob/).parentElement).toHaveTextContent('rejected a, b');
    expect(screen.getByText(/position 2 of 2/)).toBeInTheDocument();
    expect(screen.getAllByText(/Waiting in the concurrency group/)).toHaveLength(3);
  });

  test('a run that waits for nothing draws nothing', () => {
    const { container } = render(<Waits answer={answerOf()} canWrite now={NOW} onAct={onAct()} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('fitZoom', () => {
  function scrollerOf(clientWidth: number, natural: { left: number; width: number } | null) {
    const scroller = document.createElement('div');
    Object.defineProperty(scroller, 'clientWidth', { value: clientWidth });
    if (!natural) return scroller;
    const graph = document.createElement('div');
    graph.className = 'act-graph';
    graph.style.zoom = '0.5';
    const last = document.createElement('div');
    Object.defineProperty(last, 'offsetLeft', { value: natural.left });
    Object.defineProperty(last, 'offsetWidth', { value: natural.width });
    graph.appendChild(last);
    scroller.appendChild(graph);
    return scroller;
  }

  test('is 1 with nothing to measure', () => {
    expect(fitZoom(null)).toBe(1);
    expect(fitZoom(undefined)).toBe(1);
    expect(fitZoom(scrollerOf(500, null))).toBe(1);
    const noColumn = document.createElement('div');
    const graph = document.createElement('div');
    graph.className = 'act-graph';
    noColumn.appendChild(graph);
    expect(fitZoom(noColumn)).toBe(1);
    expect(fitZoom(scrollerOf(500, { left: 0, width: 0 }))).toBe(1);
  });

  test('fits the columns to the room, never above 1 and never below 0.4, and leaves the zoom as it was', () => {
    const roomy = scrollerOf(1032, { left: 200, width: 300 });
    expect(fitZoom(roomy)).toBe(1);
    const tight = scrollerOf(432, { left: 300, width: 300 });
    expect(fitZoom(tight)).toBeCloseTo(0.66, 5);
    expect(need(tight.querySelector<HTMLElement>('.act-graph'), 'graph').style.zoom).toBe('0.5');
    expect(fitZoom(scrollerOf(100, { left: 900, width: 100 }))).toBeCloseTo(0.4, 5);
  });
});

describe('the graph', () => {
  const workflowAnswer = (patch: Partial<RunAnswer> = {}) =>
    answerOf(
      {
        workflow: {
          jobs: [
            { key: 'build', name: 'build' },
            { key: 'test', name: 'test', needs: ['build'], matrix: true },
            { key: 'deploy', needs: ['test'], uses: './.github/workflows/d.yml' },
            { key: 'late', needs: ['build'] },
            { key: 'grid', matrix: true },
          ],
        },
        jobs: [job(1, 'build'), job(2, 'test (a)'), job(3, 'test (b)', { conclusion: 'failure' }), job(4, 'deploy / go'), job(5, 'stray')],
        ...patch,
      },
      { status: 'completed' },
    );

  function stubLayout() {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
      frames.push(fn);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('CSS', { escape: (text: string) => text });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 50 });
    Object.defineProperty(HTMLElement.prototype, 'offsetLeft', { configurable: true, get: () => 10 });
    Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get: () => 20 });
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 30 });
    return frames;
  }
  afterEach(() => {
    for (const name of ['offsetWidth', 'offsetLeft', 'offsetTop', 'offsetHeight']) Reflect.deleteProperty(HTMLElement.prototype, name);
  });

  test('draws a node for each job of the file, the ones of the file that did not start as skipped, and the others apart', () => {
    const a = onAct();
    render(<RunPage answer={workflowAnswer()} tab="summary" canWrite graphOpen={new Set(['test'])} zoom={0.8} now={NOW} onAct={a} />);
    expect(screen.getByText('Matrix: test')).toBeInTheDocument();
    expect(screen.getByText('deploy')).toBeInTheDocument();
    expect(screen.getByText('Other jobs')).toBeInTheDocument();
    expect(screen.getByText('2 of 2 jobs completed', { exact: false })).toBeInTheDocument();
    expect(screen.getByTitle('Not started')).toBeInTheDocument();
    expect(screen.getByText('Matrix: grid')).toBeInTheDocument();
    expect(screen.getAllByText('Not started').length).toBeGreaterThan(0);
    expect(need(document.querySelector('.act-graph'), 'graph')).toHaveStyle({ zoom: '0.8' });
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    fireEvent.click(need(screen.getAllByRole('button', { name: 'Show all jobs' }).at(0), 'toggle'));
    fireEvent.click(screen.getByTitle('test (a)'));
    expect(a).toHaveBeenCalledTimes(3);
  });

  test('a zoom that is not a number is 1, and the zoom tools ask the page', () => {
    const a = onAct();
    render(<RunPage answer={workflowAnswer()} tab="summary" canWrite graphOpen={new Set()} zoom={Number.NaN} now={NOW} onAct={a} />);
    expect(need(document.querySelector('.act-graph'), 'graph')).toHaveStyle({ zoom: '1' });
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(a).toHaveBeenCalledTimes(3);
  });

  test("says why it follows GitHub's list when the file could not be read", () => {
    render(<RunPage answer={workflowAnswer({ workflow: { jobs: [], error: 'No such file' } })} tab="summary" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={onAct()} />);
    expect(screen.getByText('The graph follows the jobs GitHub lists: No such file')).toBeInTheDocument();
    cleanup();
    render(<RunPage answer={answerOf({ jobs: [], workflow: undefined })} tab="summary" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={onAct()} />);
    expect(document.querySelector('.act-graph-wrap')).toBeNull();
  });

  test('a graph with no jobs draws nothing', () => {
    const { container } = render(<GraphBody graph={AM.graphLayout([], [], 0, true)} open={new Set()} zoom={1} onAct={onAct()} />);
    expect(container.innerHTML).toBe('');
  });

  test('draws the lines between the boxes once the layout is measured, and only again when they moved', () => {
    const frames = stubLayout();
    const answer = answerOf({ workflow: { jobs: [{ key: 'build' }, { key: 'test', needs: ['build'] }, { key: 'ghost', needs: ['build'] }] }, jobs: [job(1, 'build'), job(2, 'test')] });
    const view = render(<RunPage answer={answer} tab="summary" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={onAct()} />);
    act(() => {
      frames.splice(0).forEach((fn) => fn(0));
    });
    expect(document.querySelectorAll('.act-graph-edges path')).toHaveLength(2);
    expect(need(document.querySelector('.act-graph-edges path'), 'path').getAttribute('d')).toMatch(/^M\d+,\d+ C/);
    const before = need(document.querySelector('.act-graph-edges'), 'svg').outerHTML;
    view.rerender(<RunPage answer={answer} tab="summary" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={onAct()} />);
    act(() => {
      frames.splice(0).forEach((fn) => fn(0));
    });
    expect(need(document.querySelector('.act-graph-edges'), 'svg').outerHTML).toBe(before);
  });

  test('an edge to a job that has no box is left out', () => {
    const frames = stubLayout();
    const graph = AM.graphLayout([{ key: 'a' }, { key: 'b', needs: ['a'] }], [job(1, 'a'), job(2, 'b')], NOW.getTime(), true);
    const { container } = render(<GraphBody graph={{ ...graph, edges: [...graph.edges, { from: 'nope', to: 'b' }] }} open={new Set()} zoom={1} onAct={onAct()} />);
    expect(container.querySelectorAll('.act-graph-edges path')).toHaveLength(0);
    expect(frames).toHaveLength(0);
  });
});

describe('the summary', () => {
  const summary = (answer: RunAnswer) => {
    const a = onAct();
    render(<RunPage answer={answer} tab="summary" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={a} />);
    return a;
  };

  test('a push names who pushed and the commit, which opens', () => {
    const a = summary(answerOf());
    expect(screen.getByText(/dev-one pushed/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'abcdef1' }));
    expect(a).toHaveBeenCalledTimes(1);
    expect(screen.getByText('main')).toHaveClass('act-branch');
  });

  test('another event with a pull request names it, and without one it says what triggered it', () => {
    summary(answerOf({}, { event: 'pull_request', pullRequests: [{ number: 12 }], triggeringActor: 'ann', branch: undefined }));
    expect(screen.getByRole('button', { name: '#12' })).toBeInTheDocument();
    expect(screen.getByText(/ann ·/)).toBeInTheDocument();
    cleanup();
    summary(answerOf({}, { event: 'schedule', actor: undefined }));
    expect(document.querySelector('.act-summary-cell--wide .act-v')?.textContent).toBeTruthy();
  });

  test('shows the duration, a dash without one, and the number of artifacts', () => {
    summary(answerOf({ artifacts: [{ id: 1, name: 'a', size: 10 }] }));
    const value = (label: string) =>
      need(
        screen.getAllByText(label).find((node) => node.className === 'act-k'),
        label,
      ).nextElementSibling?.textContent;
    expect(value('Total duration')).not.toBe('–');
    expect(value('Artifacts')).toBe('1');
    cleanup();
    summary(answerOf({ jobs: [], artifacts: undefined }, { status: 'queued', conclusion: null, startedAt: null, createdAt: null }));
    expect(value('Total duration')).toBe('–');
    expect(value('Artifacts')).toBe('–');
  });

  test('a run answered with no list of jobs still draws its page', () => {
    summary(answerOf({ jobs: undefined }));
    expect(screen.getByRole('heading', { name: /Fix the build/ })).toBeInTheDocument();
  });

  test("the Workflow file tab is only the head, and the Usage tab lists each job's run time", () => {
    render(<RunPage answer={answerOf()} tab="workflow" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={onAct()} />);
    expect(document.querySelector('.act-summary-box')).toBeNull();
    cleanup();
    const answer = answerOf({ jobs: [job(1, 'build'), job(2, 'lint', { startedAt: null, completedAt: null, status: 'queued', conclusion: null })] });
    render(<RunPage answer={answer} tab="usage" canWrite graphOpen={new Set()} zoom={1} now={NOW} onAct={onAct()} />);
    const table = need(document.querySelector<HTMLElement>('.act-usage'), 'usage table');
    expect(within(table).getByText(/build/)).toBeInTheDocument();
    expect(within(table).getAllByText('–')).toHaveLength(1);
  });

  test('the Usage tab of a run with no jobs totals 0s', () => {
    render(<Usage answer={answerOf({ jobs: undefined })} now={NOW} />);
    expect(need(document.querySelector('.act-tfoot'), 'total').textContent).toBe('0s');
  });
});

describe('Annotations', () => {
  const jobs = [job(1, 'build'), job(2, 'lint')];
  const note = (level: string, patch: Partial<Annotation> = {}): Annotation => ({ level, message: `${level} message`, ...patch });
  const show = (byJob: Record<string, AnnotationEntry> | undefined, extra: Partial<React.ComponentProps<typeof Annotations>> = {}) => {
    const a = onAct();
    const view = render(<Annotations byJob={byJob} jobs={jobs} onAct={a} {...extra} />);
    return { a, view };
  };

  test('is nothing without annotations, for a job with none, or without jobs', () => {
    expect(show(undefined).view.container.innerHTML).toBe('');
    cleanup();
    expect(show({ 1: [], 2: { items: [] } }).view.container.innerHTML).toBe('');
    cleanup();
    const noJobs = render(<Annotations byJob={{ 1: [note('failure')] }} jobs={unchecked<JobInfo[]>(undefined)} onAct={onAct()} />);
    expect(noJobs.container.innerHTML).toBe('');
  });

  test('counts the errors, warnings and notices, lists each with its job, title and place, and says how many more are on GitHub', () => {
    const { a } = show(
      {
        1: [note('failure', { title: 'Test', path: 'src/a.ts', startLine: 3 }), note('failure'), note('warning', { path: '.github' })],
        2: { items: [note('notice', { path: 'b.ts' })], total: 4 },
      },
      { sha: 'abc', title: 'Problems' },
    );
    expect(screen.getByRole('heading', { name: 'Problems' })).toBeInTheDocument();
    expect(screen.getByText('2 errors and 1 warning and 1 notice')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'src/a.ts#L3' })).toHaveAttribute('data-sha', 'abc');
    expect(screen.getByRole('button', { name: 'b.ts' })).toHaveAttribute('data-line', '');
    expect(screen.queryByRole('button', { name: '.github' })).toBeNull();
    expect(screen.getByText('3 more annotations on GitHub')).toBeInTheDocument();
    fireEvent.click(need(screen.getAllByRole('button', { name: 'build' }).at(0), 'job link'));
    expect(a).toHaveBeenCalledTimes(1);
  });

  test('one of a kind is singular, and a total no larger than the list adds nothing', () => {
    show({ 1: { items: [note('failure')], total: 1 } });
    expect(screen.getByText('1 error')).toBeInTheDocument();
    expect(screen.queryByText(/more annotation/)).toBeNull();
  });
});

describe('Artifacts', () => {
  const art = (id: number, patch: Partial<Artifact> = {}): Artifact => ({ id, name: `artifact-${id}`, size: 2048, ...patch });

  test('is nothing without artifacts', () => {
    expect(render(<Artifacts artifacts={undefined} canWrite now={NOW} onAct={onAct()} />).container.innerHTML).toBe('');
    cleanup();
    expect(render(<Artifacts artifacts={[]} canWrite now={NOW} onAct={onAct()} />).container.innerHTML).toBe('');
  });

  test('lists each with its size, digest and expiry, to download, and to delete with write access', () => {
    const a = onAct();
    render(<Artifacts artifacts={[art(1, { digest: `sha256:${'a'.repeat(64)}`, expiresAt: '2026-02-01T00:00:00Z' }), art(2)]} canWrite now={NOW} onAct={a} />);
    expect(screen.getByText(`sha256:${'a'.repeat(12)}…`)).toBeInTheDocument();
    expect(screen.getByText('–')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Download artifact-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete artifact-2' }));
    expect(a).toHaveBeenCalledTimes(2);
    cleanup();
    render(<Artifacts artifacts={[art(1)]} canWrite={false} now={NOW} onAct={a} />);
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull();
  });
});
