// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Management pages' controller over a fake preload API and a recording host: the readings and what they do with answers
// that fail, arrive late or carry the rate budget, the cache filters, and the deployments' pages.
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { need } from '../../../../../testing/need-value';
import { partly, unchecked } from '../../../../../testing/stand-in';
import type { WindowApi } from '../../../../common/ipc/types';
import { ManageController, callApi } from './controller';
import type { ManageHost, ManagePage, Notice } from './types';

/** Lets what the controller started finish. */
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

function makeHost(remote: string | null = null) {
  const events: string[] = [];
  const notices: (Notice | null)[] = [];
  const rates: unknown[] = [];
  const host: ManageHost = {
    projectId: 'p1',
    repoPath: '/repo',
    remote: () => remote,
    canWrite: () => true,
    setNotice: (notice) => {
      notices.push(notice);
    },
    setRate: (rate) => {
      rates.push(rate);
    },
    loaded: () => {
      events.push('loaded');
    },
    setDialogOpen: () => {},
    refreshSoon: () => {},
    openRun: () => {},
    retry: () => {},
    openGitHubPage: () => {},
    openLink: () => {},
  };
  return { host, events, notices, rates };
}

let calls: { name: string; args: unknown[] }[];
let answers: Record<string, (...args: unknown[]) => unknown>;

beforeEach(() => {
  calls = [];
  answers = {};
  window.api = new Proxy(partly<WindowApi>({}), {
    get: (_target, name: string) => {
      return name in answers
        ? (...args: unknown[]) => {
            calls.push({ name, args });
            return need(answers[name], 'answer')(...args);
          }
        : undefined;
    },
  });
});
afterEach(() => {
  Reflect.deleteProperty(window, 'api');
});

describe('callApi', () => {
  test('answers an error for a method this version does not have, or when there is no api', async () => {
    await expect(callApi('missing')).resolves.toEqual({ error: 'This version of Axiboard cannot do that.' });
    Reflect.deleteProperty(window, 'api');
    await expect(callApi('missing')).resolves.toEqual({ error: 'This version of Axiboard cannot do that.' });
  });

  test('answers what the method answers, or an error when it answers nothing or throws', async () => {
    answers.ok = () => Promise.resolve({ ok: true });
    answers.nothing = () => Promise.resolve(null);
    answers.fails = () => Promise.reject(new Error('boom'));
    answers.failsEmpty = () => Promise.reject(new Error(''));
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the controller must cope with whatever the api rejects with
    answers.failsString = () => Promise.reject('text');
    await expect(callApi('ok', 1, 2)).resolves.toEqual({ ok: true });
    expect(calls.at(0)).toEqual({ name: 'ok', args: [1, 2] });
    await expect(callApi('nothing')).resolves.toEqual({ error: 'No answer from Axiboard.' });
    await expect(callApi('fails')).resolves.toEqual({ error: 'boom' });
    await expect(callApi('failsEmpty')).resolves.toEqual({ error: 'Error' });
    await expect(callApi('failsString')).resolves.toEqual({ error: 'text' });
  });
});

describe('the pages and their readings', () => {
  test('starts on the caches page, or the one it is given, and show changes it without telling anyone', () => {
    const { host } = makeHost();
    const controller = new ManageController(host);
    const seen: string[] = [];
    controller.subscribe(() => seen.push('told'));
    expect(controller.getSnapshot().page).toBe('caches');
    controller.show('runners');
    controller.show('runners');
    expect(controller.getSnapshot().page).toBe('runners');
    expect(seen).toEqual([]);
    expect(new ManageController(host, 'deployments').getSnapshot().page).toBe('deployments');
  });

  test('go shows a page and reads it; load reads each page, and nothing for another', async () => {
    answers.getActionsCaches = () => ({ ok: true, caches: [] });
    answers.getActionsRunners = () => ({ ok: true, runners: [] });
    answers.getActionsDeployments = () => ({ ok: true, deployments: [] });
    const { host } = makeHost();
    const controller = new ManageController(host);
    controller.go('runners');
    expect(controller.getSnapshot().page).toBe('runners');
    controller.load('caches');
    controller.load('deployments');
    controller.load(unchecked<ManagePage>('other'));
    await settle();
    expect(calls.map((call) => call.name)).toEqual(['getActionsRunners', 'getActionsCaches', 'getActionsDeployments']);
  });

  test('a reading asks with the project, the repository and the remote when there is one', async () => {
    answers.getActionsRunners = () => ({ ok: true });
    const { host } = makeHost('upstream');
    await new ManageController(host).loadRunners();
    expect(calls.at(0)?.args).toEqual(['p1', '/repo', { remote: 'upstream' }]);
    calls.length = 0;
    await new ManageController(makeHost().host).loadRunners();
    expect(calls.at(0)?.args).toEqual(['p1', '/repo', {}]);
  });

  test('a good answer is kept, with the time, and the rate budget goes to the tab', async () => {
    answers.getActionsRunners = () => ({ ok: true, runners: [], rate: { remaining: 9 } });
    const { host, events, rates } = makeHost();
    const controller = new ManageController(host);
    const before = Date.now();
    const result = await controller.loadRunners();
    expect(result).toMatchObject({ ok: true });
    const entry = controller.getSnapshot().runners;
    expect(entry).toMatchObject({ loading: false, error: null });
    expect(entry.loadedAt).toBeGreaterThanOrEqual(before);
    expect(rates).toEqual([{ remaining: 9 }]);
    expect(events).toEqual(['loaded']);
  });

  test('a good answer with no rate budget tells the tab nothing about it', async () => {
    answers.getActionsRunners = () => ({ ok: true });
    const { host, rates } = makeHost();
    await new ManageController(host).loadRunners();
    expect(rates).toEqual([]);
  });

  test('a failed answer keeps the error and its code, and a quiet one says so only when there was data', async () => {
    const { host, notices } = makeHost();
    const controller = new ManageController(host);
    answers.getActionsRunners = () => ({ ok: false, error: 'Not allowed', code: 'forbidden' });
    await controller.loadRunners({ quiet: true });
    expect(controller.getSnapshot().runners).toMatchObject({ error: 'Not allowed', errorCode: 'forbidden', data: null });
    expect(notices).toEqual([]);
    answers.getActionsRunners = () => ({ ok: true, runners: [] });
    await controller.loadRunners();
    answers.getActionsRunners = () => ({ ok: false, error: 'Later', code: '' });
    await controller.loadRunners({ quiet: true });
    expect(notices).toEqual([{ kind: 'error', text: 'Later' }]);
    expect(controller.getSnapshot().runners.errorCode).toBeNull();
    answers.getActionsRunners = () => ({ ok: false });
    await controller.loadRunners({ quiet: true });
    expect(controller.getSnapshot().runners.error).toBeNull();
    expect(notices.at(-1)).toEqual({ kind: 'error', text: '' });
    await controller.loadRunners();
    expect(notices).toHaveLength(2);
  });

  test('an answer that arrives after a newer reading began is dropped', async () => {
    const resolvers: ((value: unknown) => void)[] = [];
    answers.getActionsRunners = () =>
      new Promise((resolve) => {
        resolvers.push(resolve);
      });
    const { host, events } = makeHost();
    const controller = new ManageController(host);
    const first = controller.loadRunners();
    const second = controller.loadRunners();
    need(resolvers.at(0), 'first resolver')({ ok: true, runners: [{ id: 1 }] });
    await expect(first).resolves.toBeNull();
    expect(controller.getSnapshot().runners.data).toBeNull();
    need(resolvers.at(1), 'second resolver')({ ok: true, runners: [] });
    await second;
    expect(events).toEqual(['loaded']);
    expect(controller.getSnapshot().runners.data).toMatchObject({ runners: [] });
  });
});

describe('the cache filters', () => {
  async function controllerOnCaches() {
    answers.getActionsCaches = () => ({ ok: true, caches: [] });
    const controller = new ManageController(makeHost().host);
    await controller.loadCaches();
    calls.length = 0;
    return controller;
  }
  const askedOpts = () => need(calls.at(-1), 'call').args[2];

  test('the branch is asked as a ref, and an empty one or key as null', async () => {
    const controller = await controllerOnCaches();
    expect(controller.applyCacheFilter('abc', 'main')).toBe(true);
    await settle();
    expect(askedOpts()).toEqual({ ref: 'refs/heads/main', key: 'abc', sort: 'last_accessed_at', direction: 'desc', page: 1 });
    expect(controller.applyCacheFilter('abc', 'main')).toBe(false);
    expect(controller.applyCacheFilter('', '')).toBe(true);
    await settle();
    expect(askedOpts()).toMatchObject({ ref: null, key: null });
  });

  test('the sort, the direction and the page start again from the first page, or move by steps and never below it', async () => {
    const controller = await controllerOnCaches();
    controller.setCacheSort('size_in_bytes');
    controller.toggleCacheDirection();
    expect(controller.getSnapshot().caches.opts).toMatchObject({ sort: 'size_in_bytes', direction: 'asc', page: 1 });
    controller.toggleCacheDirection();
    expect(controller.getSnapshot().caches.opts.direction).toBe('desc');
    controller.cachePage(2);
    expect(controller.getSnapshot().caches.opts.page).toBe(3);
    controller.cachePage(-5);
    expect(controller.getSnapshot().caches.opts.page).toBe(1);
    await settle();
    expect(calls.map((call) => call.name)).toEqual(Array(5).fill('getActionsCaches'));
  });
});

describe('the deployments', () => {
  const page = (cursor: string | null, next: boolean) => ({ ok: true, deployments: [], hasNextPage: next, endCursor: cursor });

  test('an environment is read and asked for, the first time as another view may have just read it; reading again forgets the pages that were added', async () => {
    answers.getActionsDeployments = () => page('c1', true);
    const controller = new ManageController(makeHost().host);
    controller.setEnvironment('production');
    await settle();
    expect(need(calls.at(-1), 'call').args[2]).toEqual({ environment: 'production', maxAge: 60_000 });
    await controller.loadMoreDeployments();
    expect(controller.getSnapshot().deployments.more).toHaveLength(1);
    await controller.loadDeployments();
    expect(controller.getSnapshot().deployments.more).toEqual([]);
    expect(need(calls.at(-1), 'call').args[2]).toEqual({ environment: 'production' });
    controller.setEnvironment(null);
    await settle();
    expect(need(calls.at(-1), 'call').args[2]).toEqual({ environment: null });
  });

  test('more deployments follow the last page read, and stop when there is none or no next page', async () => {
    const controller = new ManageController(makeHost().host);
    await controller.loadMoreDeployments();
    expect(calls).toEqual([]);
    answers.getActionsDeployments = () => page('c1', false);
    await controller.loadDeployments();
    calls.length = 0;
    await controller.loadMoreDeployments();
    expect(calls).toEqual([]);
    answers.getActionsDeployments = () => page('c1', true);
    await controller.loadDeployments();
    answers.getActionsDeployments = () => page('c2', true);
    await controller.loadMoreDeployments();
    expect(need(calls.at(-1), 'call').args[2]).toEqual({ environment: null, after: 'c1' });
    await controller.loadMoreDeployments();
    expect(need(calls.at(-1), 'call').args[2]).toEqual({ environment: null, after: 'c2' });
    expect(controller.getSnapshot().deployments.more).toHaveLength(2);
  });

  test('a page of deployments that cannot be read is reported, with its own message or a default', async () => {
    const { host, notices } = makeHost('origin');
    const controller = new ManageController(host);
    answers.getActionsDeployments = () => page('c1', true);
    await controller.loadDeployments();
    answers.getActionsDeployments = () => ({ ok: false, error: 'Rate limited' });
    await controller.loadMoreDeployments();
    answers.getActionsDeployments = () => ({ ok: false });
    await controller.loadMoreDeployments();
    expect(notices).toEqual([
      { kind: 'error', text: 'Rate limited' },
      { kind: 'error', text: 'More deployments could not be read.' },
    ]);
    expect(need(calls.at(-1), 'call').args[2]).toEqual({ remote: 'origin', environment: null, after: 'c1' });
  });
});

describe('dialogs', () => {
  test('a dialog is shown with its own key, and closing one that is not open tells nobody', () => {
    const controller = new ManageController(makeHost().host);
    const seen: string[] = [];
    controller.subscribe(() => seen.push('told'));
    controller.closeDialog();
    expect(seen).toEqual([]);
    controller.showDialog('first');
    controller.showDialog('second');
    expect(controller.getSnapshot().dialog).toEqual({ key: 2, node: 'second' });
    controller.closeDialog();
    expect(controller.getSnapshot().dialog).toBeNull();
    expect(seen).toHaveLength(3);
  });

  test('a listener that unsubscribes is not told again', () => {
    const controller = new ManageController(makeHost().host);
    const seen: string[] = [];
    const stop = controller.subscribe(() => seen.push('told'));
    controller.showDialog('x');
    stop();
    controller.showDialog('y');
    expect(seen).toEqual(['told']);
  });
});
