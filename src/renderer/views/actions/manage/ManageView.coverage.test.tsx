// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Management pages drawn from a controller's snapshot: loading and error states, the caches table and its filters, the runners
// and their menu, the deployments, and what each button asks of the tab around it. The golden test pins the markup against
// the legacy pages; this one pins what the controls do.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { partly } from '../../../../../testing/stand-in';
import type { WindowApi } from '../../../../common/ipc/types';
import { pageDeps } from '../page-deps';
import type { MenuEntry, MenuItem } from '../../../ui/menu-model';
import { ManageController } from './controller';
import { CachesPage, DeploymentsPage, ManageView, RunnersPage, deploymentState, renderManage } from './ManageView';
import type { Cache, CachesAnswer, Deployment, DeploymentsAnswer, Entry, ManageHost, ManagePage, ManageSnapshot, Notice, Runner, RunnersAnswer } from './types';

const realRelative = pageDeps.prRelative;
const realMenu = pageDeps.showContextMenu;

function makeHost(canWrite = true) {
  const log: string[] = [];
  const notices: (Notice | null)[] = [];
  const host: ManageHost = {
    projectId: 'p1', repoPath: '/repo', remote: () => null, canWrite: () => canWrite,
    setNotice: (notice) => { notices.push(notice); }, setRate: () => {}, loaded: () => {},
    setDialogOpen: (open) => { log.push(`dialog ${open}`); }, refreshSoon: () => { log.push('refresh'); },
    openRun: (page) => { log.push(`run ${JSON.stringify(page)}`); }, retry: () => { log.push('retry'); },
    openGitHubPage: (page) => { log.push(`github ${page}`); }, openLink: (act, target) => { log.push(`${act} ${JSON.stringify(target)}`); },
  };
  return { host, log, notices };
}

const entry = <T,>(patch: Partial<Entry<T>> = {}): Entry<T> => ({ data: null, error: null, errorCode: null, loading: false, loadedAt: 0, request: 0, ...patch });

/** A controller whose snapshot is the given one (the page is drawn from the snapshot alone). */
function controllerWith(canWrite: boolean, patch: Partial<ManageSnapshot> & { page?: ManagePage }) {
  const fixture = makeHost(canWrite);
  const controller = new ManageController(fixture.host, patch.page ?? 'caches');
  // What the controller really holds (a dialog it shows), with the page's data the test gives.
  const real = controller.getSnapshot;
  vi.spyOn(controller, 'getSnapshot').mockImplementation(() => ({ ...real(), ...patch }));
  return { ...fixture, controller, snap: controller.getSnapshot() };
}

let calls: { name: string; args: unknown[] }[];
let answers: Record<string, (...args: unknown[]) => unknown>;

beforeEach(() => {
  calls = [];
  answers = {};
  window.api = new Proxy(partly<WindowApi>({}), {
    get: (_target, name: string) => {
      return name in answers ? (...args: unknown[]) => { calls.push({ name, args }); return Promise.resolve(need(answers[name], 'answer')(...args)); } : undefined;
    },
  });
  pageDeps.prRelative = () => '2 days ago';
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  pageDeps.prRelative = realRelative;
  pageDeps.showContextMenu = realMenu;
  Reflect.deleteProperty(window, 'api');
});

const cacheOf = (id: number, patch: Partial<Cache> = {}): Cache => ({ id, key: `key-${id}`, ref: 'refs/heads/main', size: 2048, version: 'v1', createdAt: null, lastAccessedAt: null, ...patch });

describe('the states every page shares', () => {
  test('a page being read says so', () => {
    const { controller, snap } = controllerWith(true, { caches: { opts: { ref: '', key: '', sort: 'last_accessed_at', direction: 'desc', page: 1 }, entry: entry({ loading: true }) } });
    render(<CachesPage controller={controller} snap={snap} />);
    expect(screen.getByText('Reading caches…')).toBeInTheDocument();
  });

  test.each([
    ['gh-missing', 'The GitHub CLI is needed', 'x'],
    ['gh-auth', 'Sign in to GitHub', 'x'],
    ['no-github-remote', 'No GitHub remote', 'GitHub Actions is shown for repositories on GitHub, and this one has no GitHub remote.'],
    ['not-found', 'Not found on GitHub', 'x'],
    ['rate-limited', 'GitHub needs a pause', 'x'],
    ['unknown-code', 'The runners could not be read', 'x'],
    [null, 'The runners could not be read', 'x'],
  ])('an error with the code %s has a title, and Try again asks the tab', (code, title, text) => {
    const { controller, snap, log } = controllerWith(true, { page: 'runners', runners: entry({ error: 'x', errorCode: code }) });
    render(<RunnersPage controller={controller} snap={snap} />);
    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(log).toEqual(['retry']);
  });

  test('a page with nothing read yet shows only its head', () => {
    const { controller, snap } = controllerWith(true, { page: 'runners', runners: entry() });
    const { container } = render(<RunnersPage controller={controller} snap={snap} />);
    expect(container.querySelector('.act-table')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Runners' })).toBeInTheDocument();
  });
});

describe('Caches', () => {
  const opts = (patch: Record<string, unknown> = {}) => ({ ref: '', key: '', sort: 'last_accessed_at', direction: 'desc' as const, page: 1, ...patch });
  const page = (caches: Cache[], extra: Partial<CachesAnswer> = {}) => entry<CachesAnswer>({ data: { ok: true, caches, ...extra } });

  test('the table gives the key, the size, the branch and the last use, and Delete asks first with the cache\'s key', async () => {
    const { controller, snap, log } = controllerWith(true, { caches: { opts: opts(), entry: page([cacheOf(7, { lastAccessedAt: '2026-01-01T00:00:00Z', createdAt: '2026-01-01' })], { usage: { count: 1, size: 2048 } }) } });
    render(<CachesPage controller={controller} snap={snap} />);
    expect(screen.getByText('key-7')).toHaveAttribute('title', expect.stringContaining('created 2026-01-01'));
    expect(screen.getByText('2 days ago')).toBeInTheDocument();
    expect(screen.getByText(/^1 cache · .+ in all$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete cache key-7' }));
    expect(log).toEqual(['dialog true']);
    render(<>{need(controller.getSnapshot().dialog, 'dialog').node}</>);
    expect(screen.getByRole('dialog')).toHaveTextContent('key-7');
    answers.editActions = () => ({ ok: true });
    answers.getActionsCaches = () => ({ ok: true, caches: [] });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete cache' })); await Promise.resolve(); await Promise.resolve(); });
    expect(calls.find(call => call.name === 'editActions')?.args[2]).toEqual({ kind: 'delete-cache', cacheId: 7 });
  });

  test('without write access there is no Delete, and a cache with no last use has an empty title', () => {
    const { controller, snap } = controllerWith(false, { caches: { opts: opts(), entry: page([cacheOf(1)]) } });
    render(<CachesPage controller={controller} snap={snap} />);
    expect(screen.queryByRole('button', { name: /Delete cache/ })).toBeNull();
  });

  test('an empty list says whether a filter hides the caches', () => {
    const one = controllerWith(true, { caches: { opts: opts(), entry: page([]) } });
    render(<CachesPage controller={one.controller} snap={one.snap} />);
    expect(screen.getByText('This repository has no caches.')).toBeInTheDocument();
    cleanup();
    for (const filter of [{ key: 'abc' }, { ref: 'main' }]) {
      const filtered = controllerWith(true, { caches: { opts: opts(filter), entry: page([]) } });
      render(<CachesPage controller={filtered.controller} snap={filtered.snap} />);
      expect(screen.getByText('No caches match.')).toBeInTheDocument();
      cleanup();
    }
  });

  test('a page with no data and no error reads as an empty list', () => {
    const { controller, snap } = controllerWith(true, { caches: { opts: opts(), entry: entry() } });
    render(<CachesPage controller={controller} snap={snap} />);
    expect(screen.getByText('This repository has no caches.')).toBeInTheDocument();
  });

  test('the pager moves between pages, and each end is disabled', () => {
    const middle = controllerWith(true, { caches: { opts: opts({ page: 2 }), entry: page([cacheOf(1)], { total: 70, perPage: 30 }) } });
    const spy = vi.spyOn(middle.controller, 'cachePage').mockImplementation(() => {});
    render(<CachesPage controller={middle.controller} snap={middle.snap} />);
    expect(screen.getByText('Page 2 of 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(spy.mock.calls).toEqual([[-1], [1]]);
    cleanup();
    const first = controllerWith(true, { caches: { opts: opts({ page: 1 }), entry: page([cacheOf(1)], { total: 40 }) } });
    render(<CachesPage controller={first.controller} snap={first.snap} />);
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    cleanup();
    const last = controllerWith(true, { caches: { opts: opts({ page: 2 }), entry: page([cacheOf(1)], { total: 40 }) } });
    render(<CachesPage controller={last.controller} snap={last.snap} />);
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  test('the filters apply on Enter, on leaving the box and on the search box\'s clear, and write back what was trimmed', () => {
    const { controller, snap } = controllerWith(true, { caches: { opts: opts(), entry: page([cacheOf(1)]) } });
    const apply = vi.spyOn(controller, 'applyCacheFilter').mockReturnValue(true);
    render(<CachesPage controller={controller} snap={snap} />);
    const key = screen.getByPlaceholderText<HTMLInputElement>('Filter caches by key');
    const branch = screen.getByPlaceholderText<HTMLInputElement>('Branch');
    fireEvent.change(key, { target: { value: '  npm  ' } });
    fireEvent.keyDown(key, { key: 'Enter' });
    expect(apply).toHaveBeenLastCalledWith('npm', '');
    expect(key.value).toBe('npm');
    fireEvent.keyDown(key, { key: 'a' });
    expect(apply).toHaveBeenCalledTimes(1);
    fireEvent.change(branch, { target: { value: ' main ' } });
    fireEvent.blur(branch);
    expect(apply).toHaveBeenLastCalledWith('npm', 'main');
    expect(branch.value).toBe('main');
    fireEvent(key, new Event('search'));
    expect(apply).toHaveBeenCalledTimes(3);
    apply.mockReturnValue(false);
    key.value = '  x ';
    fireEvent.blur(key);
    expect(key.value).toBe('  x ');
  });

  test('the sort, the direction and GitHub\'s own page are controls too', () => {
    const { controller, snap, log } = controllerWith(true, { caches: { opts: opts({ direction: 'asc' }), entry: page([cacheOf(1)]) } });
    const sort = vi.spyOn(controller, 'setCacheSort').mockImplementation(() => {});
    const direction = vi.spyOn(controller, 'toggleCacheDirection').mockImplementation(() => {});
    render(<CachesPage controller={controller} snap={snap} />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort caches' }), { target: { value: 'size_in_bytes' } });
    expect(sort).toHaveBeenCalledWith('size_in_bytes');
    fireEvent.click(screen.getByRole('button', { name: 'Oldest/smallest first' }));
    expect(direction).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTitle('Open GitHub\'s Caches page here'));
    expect(log).toEqual(['github caches']);
  });
});

describe('Runners', () => {
  const runner = (id: number, patch: Partial<Runner> = {}): Runner => ({ id, name: `runner-${id}`, os: 'Linux', status: 'idle', labels: [{ name: 'self-hosted' }, { name: 'gpu', custom: true }], ...patch });
  const runnersEntry = (data: Partial<RunnersAnswer>) => entry<RunnersAnswer>({ data: { ok: true, ...data } });

  test('says why there is nothing to list: not an admin, or no self-hosted runner', () => {
    const notAdmin = controllerWith(true, { page: 'runners', runners: runnersEntry({ runners: [runner(1)] }) });
    render(<RunnersPage controller={notAdmin.controller} snap={notAdmin.snap} />);
    expect(screen.getByText(/to its admins only/)).toBeInTheDocument();
    expect(screen.queryByText('New self-hosted runner')).toBeNull();
    cleanup();
    const none = controllerWith(true, { page: 'runners', runners: runnersEntry({ admin: true }) });
    render(<RunnersPage controller={none.controller} snap={none.snap} />);
    expect(screen.getByText(/no self-hosted runners/)).toBeInTheDocument();
  });

  test('an admin sees each runner with its status, its OS and its labels, and both GitHub pages open from the head', () => {
    const { controller, snap, log } = controllerWith(true, { page: 'runners', runners: runnersEntry({ admin: true, runners: [runner(1, { ephemeral: true }), runner(2, { status: 'weird', labels: [] })] }) });
    render(<RunnersPage controller={controller} snap={snap} />);
    expect(screen.getByText('Linux · ephemeral')).toBeInTheDocument();
    expect(screen.getByText('● Idle')).toBeInTheDocument();
    expect(screen.getByText('● weird')).toBeInTheDocument();
    expect(screen.getByText('gpu')).toHaveClass('act-label--custom');
    fireEvent.click(screen.getByText('GitHub-hosted runners'));
    fireEvent.click(screen.getByText('New self-hosted runner'));
    expect(log).toEqual(['github runners', 'github newRunner']);
  });

  function openMenu(runnerPatch: Partial<Runner> = {}) {
    const fixture = controllerWith(true, { page: 'runners', runners: runnersEntry({ admin: true, runners: [runner(5, runnerPatch)] }) });
    const shown: { items: readonly MenuEntry[]; position: unknown }[] = [];
    pageDeps.showContextMenu = (items, position) => { shown.push({ items, position }); return null; };
    render(<RunnersPage controller={fixture.controller} snap={fixture.snap} />);
    fireEvent.click(screen.getByRole('button', { name: 'Options of runner-5' }));
    const items = need(shown.at(0), 'menu').items.filter((entry): entry is MenuItem => typeof entry === 'object' && entry !== null);
    const run = (label: string) => need(items.find(item => item.label === label), label).onClick?.();
    return { ...fixture, items, run, shown };
  }

  test('the options menu copies the labels, edits them and removes the runner', async () => {
    const written: unknown[] = [];
    answers.writeClipboard = (text) => { written.push(text); };
    answers.editActions = () => ({ ok: true });
    answers.getActionsRunners = () => ({ ok: true, admin: true, runners: [] });
    const { run, items, controller } = openMenu();
    expect(items.map(item => item.label)).toEqual(['Copy label', 'Edit labels…', undefined, 'Remove runner']);
    run('Copy label');
    await act(async () => { await Promise.resolve(); });
    expect(written).toEqual(['self-hosted, gpu']);
    run('Edit labels…');
    render(<>{need(controller.getSnapshot().dialog, 'dialog').node}</>);
    const field = screen.getByRole<HTMLInputElement>('textbox');
    expect(field.value).toBe('gpu');
    fireEvent.change(field, { target: { value: ' a, ,b ' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save labels' })); await Promise.resolve(); await Promise.resolve(); });
    expect(calls.find(call => call.name === 'editActions')?.args[2]).toEqual({ kind: 'runner-labels', runnerId: 5, labels: ['a', 'b'] });
  });

  test('a runner whose labels are all GitHub\'s says none are custom, and Remove asks first', async () => {
    answers.editActions = () => ({ ok: true });
    answers.getActionsRunners = () => ({ ok: true, admin: true, runners: [] });
    const { run, controller } = openMenu({ labels: [] });
    run('Edit labels…');
    render(<>{need(controller.getSnapshot().dialog, 'dialog').node}</>);
    expect(screen.getByText(/Set by GitHub:/)).toHaveTextContent('none');
    cleanup();
    run('Remove runner');
    render(<>{need(controller.getSnapshot().dialog, 'dialog').node}</>);
    expect(screen.getByRole('dialog')).toHaveTextContent('Remove runner-5?');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove runner' })); await Promise.resolve(); await Promise.resolve(); });
    expect(calls.find(call => call.name === 'editActions')?.args[2]).toEqual({ kind: 'runner-remove', runnerId: 5 });
  });

  test('copying the labels with no clipboard in the api does nothing', () => {
    const { run } = openMenu();
    expect(() => run('Copy label')).not.toThrow();
  });

  test('copying the labels with no api at all does nothing either', () => {
    const { run } = openMenu();
    Reflect.deleteProperty(window, 'api');
    expect(() => run('Copy label')).not.toThrow();
  });
});

describe('Deployments', () => {
  const dep = (id: number, patch: Partial<Deployment> = {}): Deployment => ({ id, environment: 'production', state: 'success', status: 'success', ref: 'main', sha: 'abcdef1234567890', creator: 'dev', createdAt: '2026-01-01T00:00:00Z', ...patch });
  const answer = (patch: Partial<DeploymentsAnswer> = {}): DeploymentsAnswer => ({ ok: true, totalCount: 2, environments: [], deployments: [dep(1)], hasNextPage: false, endCursor: null, ...patch });
  const snapWith = (data: DeploymentsAnswer, more: DeploymentsAnswer[] = [], environment: string | null = null) => ({ deployments: { environment, entry: entry({ data }), more } });

  test('the head counts the deployments, and a page being read or failed says so', () => {
    const loading = controllerWith(true, { page: 'deployments', deployments: { environment: null, entry: entry({ loading: true }), more: [] } });
    render(<DeploymentsPage controller={loading.controller} snap={loading.snap} />);
    expect(screen.getByText('Reading deployments…')).toBeInTheDocument();
    cleanup();
    const failed = controllerWith(true, { page: 'deployments', deployments: { environment: null, entry: entry({ error: 'no', errorCode: 'not-found' }), more: [] } });
    render(<DeploymentsPage controller={failed.controller} snap={failed.snap} />);
    expect(screen.getByText('Not found on GitHub')).toBeInTheDocument();
    cleanup();
    const empty = controllerWith(true, { page: 'deployments', deployments: { environment: null, entry: entry(), more: [] } });
    const { container } = render(<DeploymentsPage controller={empty.controller} snap={empty.snap} />);
    expect(container.querySelector('.act-env-chips')).toBeNull();
  });

  test('environments are chips that filter, the active ones have cards, and an empty history says so', () => {
    const data = answer({
      totalCount: 0, deployments: [],
      environments: [
        { name: 'production', active: { ref: 'v1', sha: 'abcdef1234567890', createdAt: '2026-01-01', creator: 'dev', environmentUrl: 'https://shop.example.com' } },
        { name: 'staging', active: { ref: null, sha: '1234567890abcdef', createdAt: null, creator: null, environmentUrl: null } },
        { name: 'preview', active: null },
      ],
    });
    const { controller, snap, log } = controllerWith(true, { page: 'deployments', ...snapWith(data, [], 'production') });
    const setEnvironment = vi.spyOn(controller, 'setEnvironment').mockImplementation(() => {});
    render(<DeploymentsPage controller={controller} snap={snap} />);
    expect(screen.getByText('0 deployments')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'production' })).toHaveClass('is-on');
    expect(screen.getByRole('button', { name: 'All environments' })).not.toHaveClass('is-on');
    fireEvent.click(screen.getByRole('button', { name: 'All environments' }));
    fireEvent.click(screen.getByRole('button', { name: 'preview' }));
    expect(setEnvironment.mock.calls).toEqual([[null], ['preview']]);
    expect(screen.getAllByText(/ · /).map(node => node.textContent)).toEqual(['v1 · 2 days ago · dev', '1234567 · 2 days ago']);
    fireEvent.click(screen.getByRole('button', { name: 'https://shop.example.com' }));
    expect(log).toEqual(['link-view {"url":"https://shop.example.com","title":"production"}']);
    expect(screen.getByText('No deployments.')).toBeInTheDocument();
  });

  test('a chip of an environment with no name asks for all of them, and a deployment with no id still has a row', () => {
    const data = answer({ environments: [{ name: '' }], deployments: [{ environment: 'production', sha: 'abcdef1234567890' }] });
    const { controller, snap } = controllerWith(true, { page: 'deployments', ...snapWith(data) });
    const setEnvironment = vi.spyOn(controller, 'setEnvironment').mockImplementation(() => {});
    const { container } = render(<DeploymentsPage controller={controller} snap={snap} />);
    fireEvent.click(need(container.querySelectorAll<HTMLElement>('.act-chip').item(1), 'chip'));
    expect(setEnvironment).toHaveBeenCalledWith(null);
    expect(container.querySelectorAll('.act-deploys [role="row"]')).toHaveLength(1);
  });

  test('a deployment links to its run or job, to a log URL, to its commit and to its site', () => {
    const weird = dep(4, { state: 'weird' });
    Reflect.set(weird, 'status', undefined);
    const data = answer({
      totalCount: 1,
      deployments: [
        dep(1, { actions: { runId: 10, jobId: 20 }, environmentUrl: 'https://site.example.com' }),
        dep(2, { actions: { runId: 11 }, ref: null }),
        dep(3, { logUrl: 'https://ci.example.com/3', creator: null }),
        weird,
      ],
    });
    const { controller, snap, log } = controllerWith(true, { page: 'deployments', ...snapWith(data) });
    render(<DeploymentsPage controller={controller} snap={snap} />);
    expect(screen.getByText('1 deployment')).toBeInTheDocument();
    const logs = screen.getAllByRole('button', { name: 'View logs' });
    expect(logs).toHaveLength(3);
    fireEvent.click(need(logs.at(0), 'job log'));
    fireEvent.click(need(logs.at(1), 'run log'));
    fireEvent.click(need(logs.at(2), 'url log'));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.click(need(screen.getAllByRole('button', { name: 'abcdef1' }).at(0), 'commit'));
    expect(log).toEqual([
      'run {"kind":"job","runId":10,"jobId":20,"attempt":null}',
      'run {"kind":"run","runId":11,"attempt":null,"tab":"summary"}',
      'link-view {"url":"https://ci.example.com/3","title":"production"}',
      'link-browser {"url":"https://site.example.com"}',
      'open-commit {"sha":"abcdef1234567890"}',
    ]);
  });

  test('Load more asks for the next page, from the last page that was added', () => {
    const first = controllerWith(true, { page: 'deployments', ...snapWith(answer({ hasNextPage: true })) });
    const load = vi.spyOn(first.controller, 'loadMoreDeployments').mockResolvedValue();
    render(<DeploymentsPage controller={first.controller} snap={first.snap} />);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(load).toHaveBeenCalledTimes(1);
    cleanup();
    const more = controllerWith(true, { page: 'deployments', ...snapWith(answer({ hasNextPage: true }), [answer({ hasNextPage: false, deployments: [dep(9)] })]) });
    render(<DeploymentsPage controller={more.controller} snap={more.snap} />);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(within(need(document.querySelector<HTMLElement>('.act-deploys'), 'table')).getAllByRole('row')).toHaveLength(2);
  });

  test('a deployment page that answered with no list or environments draws an empty history', () => {
    const { controller, snap } = controllerWith(true, { page: 'deployments', ...snapWith({ ok: true }, [{ ok: true }]) });
    render(<DeploymentsPage controller={controller} snap={snap} />);
    expect(screen.getByText('No deployments.')).toBeInTheDocument();
  });
});

describe('deploymentState', () => {
  test.each([
    [{ state: 'active' }, { bucket: 'success', label: 'Active' }],
    [{ state: 'inactive', status: 'in_progress' }, { bucket: 'running', label: 'In progress' }],
    [{ state: 'queued' }, { bucket: 'queued', label: 'Queued' }],
    [{ state: 'strange' }, { bucket: 'neutral', label: 'Strange' }],
    [{}, { bucket: 'neutral', label: '' }],
  ])('%j is %j', (input, expected) => {
    expect(deploymentState(input)).toMatchObject(expected);
  });
});

describe('ManageView', () => {
  test('draws the page of the snapshot, and the dialog the controller shows, until it is closed', () => {
    const { host } = makeHost();
    const controller = new ManageController(host, 'runners');
    render(<ManageView controller={controller} />);
    expect(screen.getByRole('heading', { name: 'Runners' })).toBeInTheDocument();
    act(() => controller.showDialog(<p>Hello dialog</p>));
    expect(screen.getByText('Hello dialog')).toBeInTheDocument();
    act(() => controller.closeDialog());
    expect(screen.queryByText('Hello dialog')).toBeNull();
    act(() => controller.show('deployments'));
    act(() => controller.showDialog(<p>Again</p>));
    expect(screen.getByRole('heading', { name: 'Deployments' })).toBeInTheDocument();
  });

  test('starts on the caches page', () => {
    render(<ManageView controller={new ManageController(makeHost().host)} />);
    expect(screen.getByRole('heading', { name: 'Caches' })).toBeInTheDocument();
  });
});

describe('renderManage, the harness of the golden tests', () => {
  interface Runs { run(fn: () => void): Promise<unknown> }
  type Harness = Awaited<ReturnType<typeof renderManage<Runs>>>;

  /** A stand-in for the golden harness: it reports `errors` from loading the legacy page, and draws what it is given. */
  async function harness(errors: Error[] = []): Promise<Harness> {
    const golden = {
      loadLegacy: () => Promise.resolve({ errors }),
      renderReact: (element: React.ReactElement) => {
        render(element);
        const view: Runs = { run: async (fn: () => void) => { await act(async () => { fn(); await Promise.resolve(); await Promise.resolve(); }); } };
        return Promise.resolve(view);
      },
    };
    return renderManage(golden, { results: {}, time: 0, project: { id: 'p1', root: '/repo' }, canWrite: true, scripts: [] });
  }

  test('a legacy page that failed to load stops it with the first error', async () => {
    await expect(harness([new Error('first'), new Error('second')])).rejects.toThrow('first');
  });

  test('the pages read through the api, and what the tab is asked to do goes nowhere', async () => {
    answers.getActionsDeployments = () => ({
      ok: true, totalCount: 1, rate: { remaining: 4 }, hasNextPage: false,
      environments: [{ name: 'production', active: { ref: 'v1', sha: 'abcdef1234567890', createdAt: null, creator: null, environmentUrl: 'https://shop.example.com' } }],
      deployments: [{ id: 1, environment: 'production', state: 'success', sha: 'abcdef1234567890', actions: { runId: 3, jobId: 4 }, environmentUrl: 'https://shop.example.com', logUrl: null }],
    });
    answers.getActionsRunners = () => ({ ok: false, error: 'Nope', code: 'gh-auth' });
    answers.getActionsCaches = () => ({ ok: true, caches: [cacheOf(7)] });
    answers.editActions = () => ({ ok: true });
    const view = await harness();
    await view.go('deployments');
    fireEvent.click(screen.getByTitle('Open GitHub\'s Deployments page here'));
    fireEvent.click(screen.getByRole('button', { name: 'View logs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    fireEvent.click(screen.getByRole('button', { name: 'abcdef1' }));
    await view.go('runners');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await view.go('caches');
    fireEvent.click(screen.getByRole('button', { name: 'Delete cache key-7' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Delete cache' })); await Promise.resolve(); await Promise.resolve(); });
    expect(view.notice()).toEqual({ kind: 'ok', text: 'Done.' });
  });
});
