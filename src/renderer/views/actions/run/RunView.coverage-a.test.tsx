// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run page of the Actions tab: how it reads the run (answers, errors, quiet readings, the stores that stay small),
// what each of its actions asks of the tab, and the dialogs it opens.
// Run: npx vitest run src/renderer/views/actions/run/RunView.coverage-a.test.tsx
import { callsOf, first, must } from '../../../../../testing/must';
import { partly } from '../../../../../testing/stand-in';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { SHA, installApi, jobInfo, lastMenu, menuItem, makeHost, mountRunView, runAnswer, runInfo, settle } from '../../../../../testing/run-view-harness';
import type { Api } from '../../../../../testing/run-view-harness';

let api: Api;
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(window, 'api');
  vi.useRealTimers();
});
const q = (selector: string): HTMLElement => first(document, selector);
const results = (extra: Record<string, unknown> = {}) => ({
  getActionsRun: runAnswer(),
  getActionsJob: { ok: true, job: jobInfo(7), annotations: [] },
  saveActionsLog: { ok: true, message: 'Log saved.' },
  saveActionsArtifact: { ok: true, message: 'Artifact saved.' },
  editActions: { ok: true, message: 'Done it.' },
  openFileWindow: false,
  getActionsStepLog: { ok: true, text: 'a line', truncated: false },
  ...extra,
});
const open = (extra: Record<string, unknown> = {}, props: Parameters<typeof mountRunView>[0] = {}, host = makeHost()) => {
  api = installApi(results(extra));
  return mountRunView(props, host);
};

describe('reading the run', () => {
  test('reads it with the repository, the remote and the attempt, and tells the tab', async () => {
    const m = await open({ getActionsRun: runAnswer({ rate: { remaining: 4000 } }) }, { remote: 'upstream', page: { kind: 'run', runId: 900, attempt: 2, tab: 'summary' } });
    expect(api.getActionsRun).toHaveBeenCalledWith('p1', '/home/user/demo-shop', { remote: 'upstream', runId: 900, attempt: 2 });
    expect(q('.act-page-title h2').textContent).toContain('Fix the cart');
    expect(m.host.rate).toHaveBeenCalledWith({ remaining: 4000 });
    expect(m.host.loaded).toHaveBeenCalledWith('run', expect.objectContaining({ ok: true }));
    expect(m.host.changed).toHaveBeenCalled();
  });

  test('works with a host that has no rate, loaded or changed', async () => {
    const host = makeHost();
    const { rate, loaded, changed, ...bare } = host;
    expect([rate, loaded, changed]).toHaveLength(3);
    api = installApi(results({ getActionsRun: runAnswer({ rate: { remaining: 3 } }) }));
    const m = await mountRunView({}, partly<typeof host>(bare));
    expect(q('.act-page-title h2')).not.toBeNull();
    await m.press('retry');
  });

  test('says it is reading, and shows an error with Try again going to the tab', async () => {
    let finish: (value: unknown) => void = () => {};
    const m = await open({
      getActionsRun: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    expect(document.body.textContent).toContain('Reading the workflow run…');
    await act(async () => {
      finish({ ok: false, error: 'Sign in again', code: 'gh-auth' });
      await Promise.resolve();
    });
    await settle();
    expect(document.body.textContent).toContain('Sign in to GitHub');
    expect(m.host.loaded).toHaveBeenCalledWith('run', null);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(m.host.retry).toHaveBeenCalledTimes(1);
  });

  test('without a retry in the host the page reads again itself', async () => {
    const host = makeHost();
    const { retry, ...noRetry } = host;
    expect(retry).toBeDefined();
    api = installApi(results({ getActionsRun: { ok: false, error: 'Nope' } }));
    await mountRunView({}, partly<typeof host>(noRetry));
    expect(document.body.textContent).toContain('The workflow run could not be read');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(api.getActionsRun).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['gh-missing', 'The GitHub CLI is needed'],
    ['no-github-remote', 'No GitHub remote'],
    ['not-found', 'Not found on GitHub'],
    ['rate-limited', 'GitHub needs a pause'],
    ['strange', 'The workflow run could not be read'],
  ])('an error with the code %s', async (code, title) => {
    await open({ getActionsRun: { ok: false, error: 'Details', code } });
    expect(q('.git-empty-title').textContent).toBe(title);
    expect(document.body.textContent).toContain(code === 'no-github-remote' ? 'this one has no GitHub remote' : 'Details');
  });

  test('an error with no words shows an empty line, and an answer that is not there or throws is an error too', async () => {
    await open({ getActionsRun: { ok: false } });
    expect(must(q('.act-empty').children[1]).textContent).toBe('');
    cleanup();
    await open({ getActionsRun: () => Promise.resolve(null) });
    expect(document.body.textContent).toContain('No answer from Axiboard.');
    cleanup();
    await open({ getActionsRun: () => Promise.reject(new Error('Socket closed')) });
    expect(document.body.textContent).toContain('Socket closed');
    cleanup();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a preload method may throw what is not an Error
    await open({ getActionsRun: () => Promise.reject(404) });
    expect(document.body.textContent).toContain('404');
    cleanup();
    await open({});
    cleanup();
    api = installApi({});
    await mountRunView();
    expect(document.body.textContent).toContain('This version of Axiboard cannot do that.');
    cleanup();
    Reflect.deleteProperty(window, 'api');
    await mountRunView();
    expect(document.body.textContent).toContain('This version of Axiboard cannot do that.');
  });

  test('a reading that comes after the page left changes nothing', async () => {
    let finish: (value: unknown) => void = () => {};
    const m = await open({
      getActionsRun: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    m.unmount();
    m.host.changed.mockClear();
    await act(async () => {
      finish(runAnswer());
      await Promise.resolve();
    });
    expect(m.host.changed).not.toHaveBeenCalled();
    expect(m.host.loaded).toHaveBeenCalled();
  });

  test('a newer reading wins over an older one that comes after it', async () => {
    const answers: ((value: unknown) => void)[] = [];
    const m = await open({
      getActionsRun: () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    });
    m.rerender({ refreshToken: 1 });
    await settle();
    expect(answers).toHaveLength(2);
    await act(async () => {
      must(answers[1])(runAnswer({ run: runInfo({ title: 'Newer' }) }));
      await Promise.resolve();
    });
    await act(async () => {
      must(answers[0])(runAnswer({ run: runInfo({ title: 'Older' }) }));
      await Promise.resolve();
    });
    await settle();
    expect(q('.act-page-title h2').textContent).toContain('Newer');
  });

  test('a quiet reading that fails over a run already shown says so in a notice, and keeps the run', async () => {
    const m = await open();
    api.getActionsRun.mockResolvedValueOnce({ ok: false, error: 'Hiccup' });
    m.rerender({ refreshToken: 1 });
    await settle();
    expect(m.host.notice).toHaveBeenCalledWith({ kind: 'error', text: 'Hiccup' });
    expect(q('.act-page-title h2').textContent).toContain('Fix the cart');
    api.getActionsRun.mockResolvedValueOnce({ ok: false });
    m.rerender({ refreshToken: 2 });
    await settle();
    expect(m.host.notice).toHaveBeenLastCalledWith({ kind: 'error', text: '' });
  });

  test("the runs it keeps are at most 30, and the tab's copy of the oldest goes", async () => {
    const keep = new Map<string, unknown>();
    const m = await open({}, { keep });
    for (let i = 1; i <= 31; i++) {
      m.rerender({ page: { kind: 'run', runId: 1000 + i, attempt: null, tab: 'summary' } });
      await settle();
    }
    expect(keep.has('run:900@')).toBe(false);
    expect(keep.has('run:1031@')).toBe(true);
    expect([...keep.keys()].filter((key) => key.startsWith('run:'))).toHaveLength(30);
  });

  test("the store of a project and repository is kept in the tab's map, and a new one starts when they change", async () => {
    const keep = new Map<string, unknown>();
    const m = await open({}, { keep });
    const first = keep.get('run-store');
    m.rerender({ page: { kind: 'run', runId: 5, attempt: null, tab: 'summary' } });
    await settle();
    expect(keep.get('run-store')).toBe(first);
    m.rerender({ repoPath: '/home/user/other' });
    await settle();
    expect(keep.get('run-store')).not.toBe(first);
    const without = await open();
    without.rerender({ projectId: 'p2' });
    await settle();
    expect(callsOf(api.getActionsRun).at(-1)?.[0]).toBe('p2');
  });
});

describe('the actions of the run page', () => {
  test('back, the tabs of the run and an action that does nothing', async () => {
    const m = await open();
    await m.press('back');
    expect(m.host.back).toHaveBeenCalledTimes(1);
    await m.press('run-tab', { tab: 'usage' });
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'run', runId: 900, attempt: null, tab: 'usage' });
    await m.press('run-tab');
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'run', runId: 900, attempt: null, tab: 'summary' });
    await m.press('retry');
    await m.press('no-such-action');
    expect(m.host.go).toHaveBeenCalledTimes(2);
  });

  test('a job opens from the graph, taking the run of the job when the page has none', async () => {
    const m = await open({ getActionsRun: runAnswer({ jobs: [jobInfo(8, { runId: 901 })] }) });
    await m.press('open-job', { id: '8' });
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'job', runId: 900, jobId: 8, attempt: null }, { replace: false });
    m.rerender({ page: { kind: 'run', runId: 0, attempt: 3, tab: 'summary' } });
    await settle();
    await m.press('open-job', { id: '8' });
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'job', runId: 901, jobId: 8, attempt: 3 }, { replace: false });
    await m.press('open-job', { id: '404' });
    expect(m.host.go).toHaveBeenLastCalledWith({ kind: 'job', runId: NaN, jobId: 404, attempt: 3 }, { replace: false });
  });

  test('the nodes of the graph open and close, and the zoom goes in steps between 40% and 160%', async () => {
    const m = await open();
    const changes = m.host.changed.mock.calls.length;
    await m.press('graph-toggle', { key: 'a' });
    await m.press('graph-toggle', { key: 'a' });
    await m.press('zoom', { by: '-1' });
    await m.press('zoom', { by: '1' });
    for (let i = 0; i < 8; i++) await m.press('zoom', { by: '1' });
    for (let i = 0; i < 20; i++) await m.press('zoom', { by: '-1' });
    await m.press('zoom', { by: '0' });
    expect(m.host.changed.mock.calls.length).toBeGreaterThan(changes + 5);
  });

  test('the attempts menu lists them, marks the one shown and goes to another', async () => {
    const m = await open({ getActionsRun: runAnswer({ attempts: 3, attempt: 2 }) });
    await m.press('attempt-menu');
    const items = lastMenu(m.host);
    expect(items.map((i) => i.label)).toEqual(['Latest #3', 'Attempt #2', 'Attempt #1']);
    expect(must(items[1]).icon).not.toBe('');
    expect(must(items[0]).icon).toBe('');
    must(items[0]).onClick?.();
    must(items[2]).onClick?.();
    expect(m.host.go).toHaveBeenNthCalledWith(1, { kind: 'run', runId: 900, attempt: null, tab: 'summary' }, { replace: true });
    expect(m.host.go).toHaveBeenNthCalledWith(2, { kind: 'run', runId: 900, attempt: 1, tab: 'summary' }, { replace: true });
    m.rerender({ page: { kind: 'run', runId: 900, attempt: null, tab: 'usage' } });
    await settle();
    await m.press('attempt-menu');
    menuItem(m.host, 0).onClick?.();
    expect(m.host.go).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'usage' }), { replace: true });
  });

  test('the attempts menu of a run with one attempt, or before the run is read, has one entry or none', async () => {
    const single = runAnswer();
    delete single.attempts;
    delete single.attempt;
    const m = await open({ getActionsRun: single });
    await m.press('attempt-menu');
    expect(lastMenu(m.host).map((i) => i.label)).toEqual(['Latest #1']);
    m.rerender({ page: { kind: 'run', runId: 555, attempt: null, tab: 'summary' } });
    api.getActionsRun.mockImplementation(() => new Promise(() => {}));
    m.rerender({ page: { kind: 'run', runId: 556, attempt: null, tab: 'summary' } });
    await settle();
    expect(document.querySelector('[data-act="attempt-menu"]')).toBeNull();
  });

  test('the re-run menu offers all the jobs, and the failed ones when some failed', async () => {
    const m = await open();
    await m.press('rerun-menu');
    expect(lastMenu(m.host).map((i) => i.label)).toEqual(['Re-run all jobs']);
    menuItem(m.host, 0).onClick?.();
    expect(m.host.rerunDialog).toHaveBeenCalledWith(expect.objectContaining({ id: 900 }), { failedOnly: false });
    cleanup();
    const failed = await open({ getActionsRun: runAnswer({ jobs: [jobInfo(1, { conclusion: 'timed_out' })] }) });
    await failed.press('rerun-menu');
    expect(lastMenu(failed.host).map((i) => i.label)).toEqual(['Re-run all jobs', 'Re-run failed jobs']);
    menuItem(failed.host, 1).onClick?.();
    expect(failed.host.rerunDialog).toHaveBeenLastCalledWith(expect.anything(), { failedOnly: true });
  });

  test('a job re-run, a commit, a pull request and the links go through the tab', async () => {
    const m = await open({ getActionsRun: runAnswer({ jobs: [jobInfo(8, { name: 'Build' })] }) });
    await m.press('rerun-job', { id: '8' });
    expect(m.host.rerunDialog).toHaveBeenCalledWith(expect.objectContaining({ id: 900 }), { jobId: 8, jobName: 'Build' });
    await m.press('rerun-job', { id: '404' });
    expect(m.host.rerunDialog).toHaveBeenCalledTimes(1);
    await m.press('open-commit', { sha: SHA });
    expect(m.host.openWeb).toHaveBeenLastCalledWith(`https://github.com/acme/widgets/commit/${SHA}`, 'a1b2c3d');
    await m.press('open-commit', { sha: 'not a sha' });
    await m.press('open-commit');
    await m.press('open-pr', { number: '17' });
    expect(m.host.openWeb).toHaveBeenLastCalledWith('https://github.com/acme/widgets/pull/17', '#17');
    expect(m.host.openWeb).toHaveBeenCalledTimes(2);
    await m.press('link-view', { url: 'https://example.com/a', title: 'A' });
    await m.press('link-view', { url: 'https://example.com/b' });
    expect(m.host.openWeb).toHaveBeenNthCalledWith(3, 'https://example.com/a', 'A');
    expect(m.host.openWeb).toHaveBeenNthCalledWith(4, 'https://example.com/b', 'GitHub');
    const openWebWindow = vi.fn();
    const openExternal = vi.fn();
    Object.assign(window.api, { openWebWindow, openExternal });
    await m.press('link-window', { url: 'https://example.com/c', title: 'C' });
    await m.press('link-window', { url: 'https://example.com/d' });
    await m.press('link-browser', { url: 'https://example.com/e' });
    expect(openWebWindow).toHaveBeenNthCalledWith(1, 'https://example.com/c', 'C');
    expect(openWebWindow).toHaveBeenNthCalledWith(2, 'https://example.com/d', 'GitHub');
    expect(openExternal).toHaveBeenCalledWith('https://example.com/e');
    Reflect.deleteProperty(window.api, 'openWebWindow');
    Reflect.deleteProperty(window.api, 'openExternal');
    await m.press('link-window', { url: 'https://example.com/c' });
    await m.press('link-browser', { url: 'https://example.com/e' });
  });

  test('a commit and a pull request need to know the repository', async () => {
    const m = await open({}, { repo: null });
    await m.press('open-commit', { sha: SHA });
    await m.press('open-pr', { number: '17' });
    expect(m.host.openWeb).not.toHaveBeenCalled();
  });

  test('an annotation opens the file in a window, or the file on GitHub when it cannot', async () => {
    const m = await open({ openFileWindow: () => Promise.resolve(true) });
    await m.press('open-annotation', { path: 'src/a.js', sha: SHA, line: '12' });
    expect(api.openFileWindow).toHaveBeenCalledWith('/home/user/demo-shop/src/a.js');
    expect(m.host.openWeb).not.toHaveBeenCalled();
    api.openFileWindow.mockResolvedValue(false);
    await m.press('open-annotation', { path: 'src/a b.js', sha: SHA, line: '12' });
    expect(m.host.openWeb).toHaveBeenLastCalledWith(`https://github.com/acme/widgets/blob/${SHA}/src/a%20b.js#L12`, 'src/a b.js');
    await m.press('open-annotation', { path: 'src/a.js' });
    expect(m.host.openWeb).toHaveBeenLastCalledWith('https://github.com/acme/widgets/blob/HEAD/src/a.js', 'src/a.js');
    const calls = callsOf(api.openFileWindow).length;
    await m.press('open-annotation', { path: '/etc/passwd' });
    await m.press('open-annotation', { path: '../up/a.js' });
    expect(api.openFileWindow).toHaveBeenCalledTimes(calls);
    expect(m.host.openWeb).toHaveBeenNthCalledWith(3, 'https://github.com/acme/widgets/blob/HEAD//etc/passwd', '/etc/passwd');
    expect(m.host.openWeb).toHaveBeenNthCalledWith(4, 'https://github.com/acme/widgets/blob/HEAD/../up/a.js', '../up/a.js');
    await m.press('open-annotation');
    expect(m.host.openWeb).toHaveBeenCalledTimes(4);
  });

  test('an annotation of a repository that is not known opens nothing on GitHub', async () => {
    const m = await open({}, { repo: null });
    await m.press('open-annotation', { path: 'src/a.js' });
    expect(m.host.openWeb).not.toHaveBeenCalled();
    m.rerender({ repoPath: '/home/user/demo-shop/' });
    await settle();
    await m.press('open-annotation', { path: 'src/a.js' });
    expect(api.openFileWindow).toHaveBeenLastCalledWith('/home/user/demo-shop/src/a.js');
  });
});
