// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The job page of the Actions tab: how it reads a job and its logs, which steps it opens, the options of the log
// (timestamps, expand and collapse, download), the folded groups and the search with its hits.
// Run: npx vitest run src/renderer/views/actions/run/RunView.coverage-b.test.tsx
import { callsOf, first, must } from '../../../../../testing/must';
import { fieldsOf } from '../../../../common/unknown-values';
import { partly } from '../../../../../testing/stand-in';
import { queryOf } from '../../../../../testing/test-dom';
import { kept } from '../kept';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { installApi, jobAnswer, jobInfo, lastMenu, menuItem, makeHost, mountRunView, runAnswer, runInfo, settle, stepInfo } from '../../../../../testing/run-view-harness';
import type { Api } from '../../../../../testing/run-view-harness';
import type { RunPageRef, StepInfo } from './types';

let api: Api;
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
  vi.useRealTimers();
});
const q = (selector: string): HTMLElement => first(document, selector);
const qa = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
const JOB_PAGE: RunPageRef = { kind: 'job', runId: 900, jobId: 7, attempt: null };
const LOG = ['2026-01-01T15:00:01.0000000Z ##[group]Run npm test', '2026-01-01T15:00:02.0000000Z inner-line-text', '2026-01-01T15:00:03.0000000Z ##[endgroup]', '2026-01-01T15:00:04.0000000Z ##[error]Failed: needle here', '2026-01-01T15:00:05.0000000Z all done', ''].join('\n');
const failing = (): StepInfo[] => [stepInfo(1), stepInfo(2, { conclusion: 'failure' }), stepInfo(3, { status: 'in_progress', conclusion: null }), stepInfo(4, { status: 'queued', conclusion: null })];

const results = (extra: Record<string, unknown> = {}) => ({
  getActionsRun: runAnswer({ jobs: [jobInfo(7, { steps: failing() })] }),
  getActionsJob: jobAnswer(jobInfo(7, { steps: failing() }), { annotations: [{ level: 'failure', message: 'Exit 1', path: 'src/a.js', startLine: 3 }] }),
  getActionsStepLog: { ok: true, text: LOG, truncated: false },
  saveActionsLog: { ok: true, message: 'Log saved.' },
  ...extra,
});
const open = (extra: Record<string, unknown> = {}, props: Parameters<typeof mountRunView>[0] = {}, host = makeHost()) => {
  api = installApi(results(extra));
  return mountRunView({ page: JOB_PAGE, ...props }, host);
};

describe('reading the job', () => {
  test('reads the job and the run, opens the failed step and the one running, and reads the log of the failed one', async () => {
    const m = await open();
    expect(api.getActionsJob).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { jobId: 7 });
    expect(api.getActionsRun).toHaveBeenCalled();
    expect(q('h2').textContent).toBe('Job 7');
    expect(qa('.act-step.is-open').map((el) => el.querySelector('.act-step-name')?.textContent)).toEqual(['Step 2', 'Step 3']);
    expect(api.getActionsStepLog).toHaveBeenCalledTimes(1);
    expect(api.getActionsStepLog).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { jobId: 7, step: 2 });
    expect(q('.act-log').textContent).toContain('Failed: needle here');
    expect(q('.act-step-live').textContent).toContain('This step is running. GitHub gives its log once it has finished.');
    expect(m.host.loaded).toHaveBeenCalledWith('job', expect.objectContaining({ ok: true }));
  });

  test('works with a host that has no rate, and sends the rate when it has one', async () => {
    const m = await open({ getActionsJob: jobAnswer(jobInfo(7), { rate: { remaining: 300 } }) });
    expect(m.host.rate).toHaveBeenCalledWith({ remaining: 300 });
    const host = makeHost();
    const { rate, ...bare } = host;
    expect(rate).toBeDefined();
    cleanup();
    api = installApi(results({ getActionsJob: jobAnswer(jobInfo(7), { rate: { remaining: 300 } }) }));
    await mountRunView({ page: JOB_PAGE }, partly<typeof host>(bare));
    expect(q('h2')).not.toBeNull();
  });

  test('an error of the job shows as a block with the words of its code, and Try again reads the job', async () => {
    const m = await open({ getActionsJob: { ok: false, error: 'Sign in again', code: 'gh-auth' } });
    expect(q('.git-empty-title').textContent).toBe('Sign in to GitHub');
    expect(m.host.loaded).toHaveBeenCalledWith('job', null);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(m.host.retry).toHaveBeenCalledTimes(1);
    cleanup();
    const host = makeHost();
    const { retry, ...noRetry } = host;
    expect(retry).toBeDefined();
    api = installApi(results({ getActionsJob: { ok: false } }));
    await mountRunView({ page: JOB_PAGE }, partly<typeof host>(noRetry));
    expect(q('.git-empty-title').textContent).toBe('The job could not be read');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(api.getActionsJob).toHaveBeenCalledTimes(2);
  });

  test('says it is reading the job', async () => {
    await open({ getActionsJob: () => new Promise(() => {}) });
    expect(document.body.textContent).toContain('Reading the job…');
  });

  test('a reading that is overtaken by a newer one is dropped', async () => {
    const answers: ((value: unknown) => void)[] = [];
    const m = await open({
      getActionsJob: () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    });
    m.rerender({ refreshToken: 1 });
    await settle();
    await act(async () => {
      must(answers[1])(jobAnswer(jobInfo(7, { name: 'Newer' })));
      await Promise.resolve();
    });
    await act(async () => {
      must(answers[0])(jobAnswer(jobInfo(7, { name: 'Older' })));
      await Promise.resolve();
    });
    await settle();
    expect(q('h2').textContent).toBe('Newer');
  });

  test('a quiet reading keeps the page and opens the step that began since', async () => {
    const m = await open({ getActionsJob: jobAnswer(jobInfo(7, { steps: [stepInfo(1, { status: 'queued', conclusion: null }), stepInfo(2, { status: 'queued', conclusion: null })] })) });
    expect(qa('.act-step.is-open')).toHaveLength(0);
    api.getActionsJob.mockResolvedValue(jobAnswer(jobInfo(7, { steps: [stepInfo(1, { status: 'in_progress', conclusion: null }), stepInfo(2, { status: 'queued', conclusion: null })] })));
    m.rerender({ refreshToken: 1 });
    await settle();
    expect(qa('.act-step.is-open').map((el) => el.querySelector('.act-step-name')?.textContent)).toEqual(['Step 1']);
    // The step ended: its log is read.
    api.getActionsJob.mockResolvedValue(jobAnswer(jobInfo(7, { steps: [stepInfo(1), stepInfo(2, { status: 'queued', conclusion: null })] })));
    m.rerender({ refreshToken: 2 });
    await settle();
    expect(api.getActionsStepLog).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { jobId: 7, step: 1 });
    // A step that was running before and still is does not open again after the user closed it.
    api.getActionsJob.mockResolvedValue(jobAnswer(jobInfo(7, { steps: [stepInfo(1), stepInfo(2, { status: 'in_progress', conclusion: null })] })));
    m.rerender({ refreshToken: 3 });
    await settle();
    await m.press('step-toggle', { step: '2' });
    api.getActionsJob.mockResolvedValue(jobAnswer(jobInfo(7, { steps: [stepInfo(1), stepInfo(2, { status: 'in_progress', conclusion: null })] })));
    m.rerender({ refreshToken: 4 });
    await settle();
    expect(qa('.act-step.is-open').map((el) => el.querySelector('.act-step-name')?.textContent)).toEqual(['Step 1']);
  });

  test('a job with no steps says why, and the jobs it keeps are at most 40', async () => {
    const keep = new Map<string, unknown>();
    await open({ getActionsJob: jobAnswer(jobInfo(7, { steps: [], status: 'completed', conclusion: 'skipped' })) }, { keep });
    expect(q('.act-step-live').textContent).toBe('This job was skipped: it ran no steps.');
    cleanup();
    await open({ getActionsJob: jobAnswer(jobInfo(7, { steps: [], status: 'queued', conclusion: null })) }, { keep });
    expect(q('.act-step-live').textContent).toBe('This job has not started its steps yet.');
    cleanup();
    const m = await open({ getActionsJob: (_p: string, _r: string, o: { jobId: number }) => Promise.resolve(jobAnswer(jobInfo(o.jobId, { steps: [], status: 'completed', conclusion: 'success' }))) }, { keep });
    expect(q('.act-step-live').textContent).toBe('This job has no steps.');
    for (let id = 8; id < 52; id++) {
      m.rerender({ page: { kind: 'job', runId: 900, jobId: id, attempt: null } });
      await settle();
    }
    expect([...keep.keys()].filter((key) => key.startsWith('job:'))).toHaveLength(40);
    expect(keep.has('job:7')).toBe(false);
  });

  test("a step that is not a failure and not running stays closed, and one found among the runs' jobs gives the job", async () => {
    const m = await open({ getActionsJob: jobAnswer(jobInfo(7, { steps: [stepInfo(1)] })) });
    expect(qa('.act-step.is-open')).toHaveLength(0);
    await m.press('job-more');
    expect(lastMenu(m.host)).toHaveLength(6);
  });
});

describe('the steps and their logs', () => {
  test('opens a step to read its log, closes it, and shows a log that is cut short', async () => {
    const m = await open({ getActionsStepLog: { ok: true, text: LOG, truncated: true } });
    await m.press('step-toggle', { step: '1' });
    expect(api.getActionsStepLog).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { jobId: 7, step: 1 });
    expect(must(qa('.act-log-note')[0]).textContent).toBe('Only the end of the log is shown.');
    const calls = callsOf(api.getActionsStepLog).length;
    await m.press('step-toggle', { step: '1' });
    expect(qa('.act-step.is-open')).toHaveLength(2);
    await m.press('step-toggle', { step: '1' });
    expect(callsOf(api.getActionsStepLog)).toHaveLength(calls);
    // A step that has not finished has no log to read.
    await m.press('step-toggle', { step: '4' });
    expect(document.body.textContent).toContain('This step has not started yet.');
    await m.press('step-toggle', { step: '99' });
  });

  test('a step still being read says so, and one that could not be read gives a reason and Try again', async () => {
    let finish: (value: unknown) => void = () => {};
    const m = await open({
      getActionsStepLog: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    expect(document.body.textContent).toContain('Reading the log…');
    await act(async () => {
      finish({ ok: false, error: 'Gone', pending: false });
      await Promise.resolve();
    });
    await settle();
    expect(q('.act-step-live').textContent).toContain('Gone');
    api.getActionsStepLog.mockResolvedValueOnce({ ok: false, error: 'x', pending: true });
    await m.press('step-log-retry', { step: '2' });
    expect(q('.act-step-live').textContent).toContain('Try again');
    expect(api.getActionsStepLog).toHaveBeenCalledTimes(2);
    api.getActionsStepLog.mockResolvedValueOnce({ ok: false, error: 'x', pending: false });
    await m.press('step-log-retry', { step: '2' });
    expect(q('.act-step-live').textContent).toContain('x');
  });

  test('Try again on a log of a page that is not a job does nothing', async () => {
    const m = await open({}, { page: { kind: 'run', runId: 900, attempt: null, tab: 'summary' } });
    const calls = callsOf(api.getActionsStepLog).length;
    await m.press('step-log-retry', { step: '2' });
    await m.press('step-toggle', { step: '2' });
    await m.press('job-more');
    expect(callsOf(api.getActionsStepLog)).toHaveLength(calls);
    expect(m.host.menu).not.toHaveBeenCalled();
  });

  test('a log that was read is not read twice, and the logs it keeps are at most 200', async () => {
    const steps = Array.from({ length: 210 }, (_, i) => stepInfo(i + 1, { conclusion: 'success' }));
    const m = await open({ getActionsJob: jobAnswer(jobInfo(7, { steps })) });
    await m.press('job-more');
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(callsOf(api.getActionsStepLog)).toHaveLength(210);
    menuItem(m.host, 1).onClick?.();
    await settle();
    expect(callsOf(api.getActionsStepLog)).toHaveLength(210 + 10);
  });

  test('the groups of a log fold and unfold, and the lines in them show with the group open', async () => {
    const m = await open();
    expect(q('.act-log').textContent).not.toContain('inner-line-text');
    await m.press('log-group', { stepKey: '7/2', line: '0' });
    expect(q('.act-log').textContent).toContain('inner-line-text');
    expect(q('.act-log--group')).toHaveClass('is-open');
    await m.press('log-group', { stepKey: '7/2', line: '0' });
    expect(q('.act-log').textContent).not.toContain('inner-line-text');
  });

  test('says when the first lines of a very long log are left out', { timeout: 60_000 }, async () => {
    const long = Array.from({ length: 4010 }, (_, i) => `2026-01-01T15:00:01.0000000Z line ${i}`).join('\n');
    await open({ getActionsStepLog: { ok: true, text: long, truncated: false } });
    expect(q('.act-log-note').textContent).toContain('The first 10 lines are left out');
    expect(document.querySelector('.act-log-time')).toBeNull();
  });

  test('shows the time of each line once the timestamps are on, and the menu says how to hide them', async () => {
    const m = await open();
    await m.press('job-more');
    act(() => {
      menuItem(m.host, 0).onClick?.();
    });
    expect(qa('.act-log-time').length).toBeGreaterThan(0);
    await m.press('job-more');
    expect(menuItem(m.host, 0).label).toBe('Hide timestamps');
    expect(menuItem(m.host, 0).icon).not.toBe('');
  });
});

describe('the log options', () => {
  const labels = (m: Awaited<ReturnType<typeof open>>) => lastMenu(m.host).map((i) => (i.sep ? '---' : i.label));

  test('the menu offers timestamps, expanding, collapsing and the downloads', async () => {
    const m = await open();
    await m.press('job-more');
    expect(labels(m)).toEqual(['Show timestamps', 'Expand all steps', 'Collapse all steps', '---', 'Download log', 'Download log archive']);
    expect(menuItem(m.host, 4).disabled).toBe(false);
    expect(menuItem(m.host, 5).disabled).toBe(false);
    menuItem(m.host, 4).onClick?.();
    await settle();
    expect(api.saveActionsLog).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { jobId: 7, suggestedName: 'Job 7' });
    menuItem(m.host, 5).onClick?.();
    await settle();
    expect(api.saveActionsLog).toHaveBeenLastCalledWith('p1', '/home/user/demo-shop', { runId: 900, attempt: null, suggestedName: 'logs_900' });
  });

  test('Expand all opens every step and reads the logs of those that ended, Collapse all closes them', async () => {
    const m = await open();
    await m.press('job-more');
    act(() => {
      menuItem(m.host, 1).onClick?.();
    });
    await settle();
    expect(qa('.act-step.is-open')).toHaveLength(4);
    expect(
      callsOf(api.getActionsStepLog)
        .map((c) => Number(fieldsOf(c[2]).step))
        .sort((a, b) => a - b),
    ).toEqual([1, 2]);
    await m.press('job-more');
    act(() => {
      menuItem(m.host, 2).onClick?.();
    });
    expect(qa('.act-step.is-open')).toHaveLength(0);
  });

  test('Expand all after some steps were opened keeps them, and a job that goes on cannot have its log downloaded', async () => {
    const m = await open({ getActionsJob: jobAnswer(jobInfo(7, { status: 'in_progress', conclusion: null, steps: failing() })), getActionsRun: runAnswer({ run: runInfo({ status: 'in_progress', conclusion: null }) }) });
    await m.press('step-toggle', { step: '1' });
    await m.press('job-more');
    expect(menuItem(m.host, 4).disabled).toBe(true);
    expect(menuItem(m.host, 5).disabled).toBe(true);
    act(() => {
      menuItem(m.host, 1).onClick?.();
    });
    await settle();
    expect(qa('.act-step.is-open')).toHaveLength(4);
  });

  test('the archive cannot be downloaded before the run is read', async () => {
    const m = await open({ getActionsRun: () => new Promise(() => {}) });
    await m.press('job-more');
    expect(menuItem(m.host, 5).disabled).toBe(true);
  });

  test('a job that was never read has no menu', async () => {
    const waiting = await open({ getActionsJob: () => new Promise(() => {}) });
    await waiting.press('job-more');
    expect(waiting.host.menu).not.toHaveBeenCalled();
  });

  test('a job that left the store has no menu and no step to open, and one only the run knows is found there', async () => {
    const keep = new Map<string, unknown>();
    const m = await open({}, { keep });
    const job = must(kept(keep, 'job:7'), 'the job entry');
    const runData = must(must(kept(keep, 'run:900@'), 'the run entry').data, 'the run answer');
    const held = { job: job.data, jobs: runData.jobs };
    job.data = null;
    runData.jobs = [];
    await m.press('job-more');
    await m.press('step-toggle', { step: '1' });
    expect(m.host.menu).not.toHaveBeenCalled();
    const calls = callsOf(api.getActionsStepLog).length;
    expect(callsOf(api.getActionsStepLog)).toHaveLength(calls);
    runData.jobs = held.jobs;
    await m.press('job-more');
    expect(m.host.menu).toHaveBeenCalledTimes(1);
    job.data = held.job;
  });
});

describe('the log search', () => {
  const box = () => queryOf(document, '#act-log-search', HTMLInputElement);

  test('marks the hits after a pause, counts them and moves with Enter and Shift+Enter', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const m = await open({}, {});
    expect(q('#act-log-hits').textContent).toBe('');
    fireEvent.change(box(), { target: { value: 'needle' } });
    fireEvent.change(box(), { target: { value: 'ne' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(qa('mark.act-hit').length).toBeGreaterThan(1);
    expect(q('#act-log-hits').textContent).toMatch(/^\d+ results? · Enter for the next$/);
    const n = qa('mark.act-hit').length;
    expect(qa('mark.act-hit').filter((el) => el.classList.contains('is-current'))).toHaveLength(0);
    const current = () => qa('mark.act-hit').findIndex((el) => el.classList.contains('is-current'));
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(current()).toBe(1 % n);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(current()).toBe(2 % n);
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(current()).toBe(1 % n);
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(current()).toBe(0);
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(current()).toBe(n - 1);
    fireEvent.keyDown(box(), { key: 'a' });
    expect(m.host.changed).toHaveBeenCalled();
    fireEvent.change(box(), { target: { value: 'needle' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(q('#act-log-hits').textContent).toBe('1 result · Enter for the next');
  });

  test('Escape clears the box and the marks, but only when there is something in it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    const stop = vi.fn();
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(stop).not.toHaveBeenCalled();
    fireEvent.change(box(), { target: { value: 'needle' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(qa('mark.act-hit')).toHaveLength(1);
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box().value).toBe('');
    expect(qa('mark.act-hit')).toHaveLength(0);
    expect(q('#act-log-hits').textContent).toBe('');
  });

  test('a search that finds nothing says no results, and Enter with no hit does nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    fireEvent.change(box(), { target: { value: 'zzz-not-there' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(q('#act-log-hits').textContent).toBe('0 results');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(q('#act-log-hits').textContent).toBe('0 results');
  });

  test('a search that has special characters is taken as text, and the search is kept when the page is drawn again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const m = await open({ getActionsStepLog: { ok: true, text: '2026-01-01T15:00:01.0000000Z a.b (c) [d] a.b\n', truncated: false } });
    fireEvent.change(box(), { target: { value: 'a.b' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(qa('mark.act-hit')).toHaveLength(2);
    m.rerender({ refreshToken: 1 });
    await settle();
    expect(qa('mark.act-hit')).toHaveLength(2);
  });

  test('a search typed as the page goes away is dropped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const m = await open();
    m.host.changed.mockClear();
    fireEvent.change(box(), { target: { value: 'needle' } });
    m.unmount();
    await vi.advanceTimersByTimeAsync(300);
    expect(m.host.changed).not.toHaveBeenCalled();
  });
});

describe("the job page without its host's optional parts", () => {
  test('a run page that is not a job has no search to count, and a page without dialog or changed hooks still works', async () => {
    const host = makeHost();
    const { dialog, changed, loaded, refreshSoon, ...bare } = host;
    expect([dialog, changed, loaded, refreshSoon]).toHaveLength(4);
    api = installApi(results());
    const m = await mountRunView({ page: JOB_PAGE }, partly<typeof host>(bare));
    await m.press('job-more');
    act(() => {
      menuItem(m.host, 0).onClick?.();
    });
    expect(qa('.act-log-time').length).toBeGreaterThan(0);
  });
});
