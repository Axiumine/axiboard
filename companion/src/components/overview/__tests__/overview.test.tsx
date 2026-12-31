// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { router } from 'expo-router';

import { fakeAppState } from '@/overview/testing/app-state';
import { computer } from '@/overview/testing/fake-connection';
import { keepsLayouts, shown } from '@/overview/testing/layouts';
import { newOverview, NOW, ready, type OverviewScreen } from '@/overview/testing/overview';
import { projectOf } from '@/overview/testing/page';
import { useProjectUiStore } from '@/projects/ui-store';
import { queryClient } from '@/remote/query';
import type { Placed } from '@axiboard/shared/overview/types';
import { OverviewTab } from '../../project/tabs/OverviewTab';

const DAY = 86_400_000;
let day = 0;
let page: OverviewScreen;

const item = (id: string, x: number, y: number, w = 6, h = 4): Placed => ({ id, x, y, w, h });
/** Side by side, then one under them, which the narrow shapes read after the first two. */
const THREE = [item('issues', 6, 0), item('prs', 0, 0), item('runs', 0, 4, 12)];
const titles = () => page.texts().filter((text) => ['Pull requests', 'Issues', 'Actions'].includes(text));

const pull = (number: number, title: string, updatedAt = NOW - 60_000) => ({
  service: 'github',
  repoPath: '/work/shop',
  number,
  title,
  author: 'ada',
  draft: false,
  review: null,
  checks: null,
  additions: null,
  deletions: null,
  createdAt: null,
  updatedAt: new Date(updatedAt).toISOString(),
});
const part = (...items: unknown[]) => ({ key: 'shop', name: 'shop', service: 'github', repoPath: '/work/shop', remote: 'origin', items, total: items.length, readAt: NOW });

beforeEach(() => {
  day += 1;
  jest.useFakeTimers({ now: NOW + day * DAY });
  fakeAppState();
  computer.reset();
  useProjectUiStore.setState({ byProject: {} } as never);
});

afterEach(async () => {
  await page.clear();
  queryClient.clear();
  computer.changes();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the shape of the Overview', () => {
  it.each([
    ['one column on a phone', 599, 0, 0],
    ['two columns on a small tablet and half a screen', 899, 3, 2],
    ['the grid as it was composed where there is room', 900, 3, 2],
  ])('is %s', async (_name, width, placed, columns) => {
    keepsLayouts(shown(THREE));
    page = newOverview({ width });
    await page.draw();
    expect(titles()).toEqual(['Pull requests', 'Issues', 'Actions']);
    const frames = page.frames();
    expect(frames).toHaveLength(placed);
    expect(new Set(frames.map(({ left }) => left)).size).toBe(columns);
  });

  it('is made again when the page is turned: a widget alone in its line takes all of it', async () => {
    keepsLayouts(shown([...THREE.slice(0, 2), item('runs', 0, 4, 4)]));
    page = newOverview({ width: 1200 });
    await page.draw();
    expect(page.frames().at(-1)?.width).toBeLessThan(410);
    await page.turnsTo(700);
    expect(page.frames().map(({ width }) => width === 700)).toEqual([false, false, true]);
    await page.turnsTo(400);
    expect(page.frames()).toEqual([]);
    expect(titles()).toEqual(['Pull requests', 'Issues', 'Actions']);
  });

  it('leaves out a widget it does not have, and keeps the others', async () => {
    keepsLayouts();
    page = newOverview();
    await page.draw();
    expect(page.has('Plan')).toBe(true);
    expect(page.has('All phases')).toBe(true);
    expect(page.texts().join()).not.toMatch(/from-the-future|does not have/);
  });

  it.each([
    [900, true],
    [899, false],
    [400, false],
  ])('has the button to compose it over the grid only: %i dp wide', async (width, isThere) => {
    keepsLayouts();
    page = newOverview({ width });
    await page.draw();
    expect(page.has('Edit overview')).toBe(isThere);
  });
});

describe('an Overview with nothing to show', () => {
  it.each([
    [1000, true, 'Press Edit overview to choose what it shows.'],
    [400, true, 'Edit overview, in the menu of the project, chooses what it shows.'],
    [1000, false, null],
  ])('says so, and how to fill it: %i dp wide, saved there: %s', async (width, canSave, how) => {
    keepsLayouts(shown([]));
    page = newOverview({ width });
    if (!canSave) computer.offers('read-overview-source', 'get-overview-layout');
    await page.draw();
    expect(page.has('This Overview has no widgets')).toBe(true);
    if (how) expect(page.has(how)).toBe(true);
    else expect(page.texts()).toEqual(['This Overview has no widgets']);
  });

  it('says so of one with widgets of a newer version only', async () => {
    keepsLayouts(shown([item('from-the-future', 0, 0)]));
    page = newOverview();
    await page.draw();
    expect(page.has('This Overview has no widgets')).toBe(true);
  });

  it('says why the layout could not be read, and reads it again when asked', async () => {
    computer.answers({ 'get-overview-layout': () => ({ error: 'The database is busy' }) });
    page = newOverview();
    await page.draw();
    await page.pass(60_000);
    expect(page.texts()).toEqual(['Could not read the layout of the Overview', 'The database is busy', 'Try again']);
    keepsLayouts();
    await page.tap('Try again');
    await page.pass(0);
    expect(page.has('Plan')).toBe(true);
    expect(page.has('Try again')).toBe(false);
  });
});

/** How far to scroll to have only the last widget in sight or close to it. */
const endOf = ({ frames }: OverviewScreen) => Number(frames().at(-1)?.top) + 300;

describe('what the Overview asks the computer', () => {
  // Three screens one under the other.
  const TALL = [item('prs', 0, 0, 12, 12), item('issues', 0, 12, 12, 12), item('runs', 0, 24, 12, 12)];

  it('is only what the widgets in sight need, once it knows how high it is', async () => {
    keepsLayouts(shown(TALL));
    page = newOverview({ width: 1000 });
    page.reads({ pulls: ready({ parts: [part(pull(7, 'Add the cart'))] }) });
    await page.draw();
    expect(page.asked()).toEqual([]);
    await page.isHigh(400);
    expect(page.asked()).toEqual(['pulls']);
    expect(page.has('#7 Add the cart')).toBe(true);
    await page.scrollsTo(endOf(page));
    expect(page.asked()).toEqual(['pulls', 'runs']);
  });

  it('is nothing while its tab is not the one in view, nor for a computer that is not there', async () => {
    keepsLayouts(shown(TALL));
    page = newOverview({ active: false });
    await page.draw();
    expect(computer.callsOf('get-overview-layout')).toEqual([]);
    await page.draw({ active: true });
    await page.isHigh(400);
    // A phone also asks what waits, for the cards on top.
    expect(page.asked()).toEqual(['waiting', 'pulls']);
    await page.draw({ active: false });
    await page.pass(60 * 60_000);
    expect(page.asked()).toEqual(['waiting', 'pulls']);
    await act(async () => {
      computer.lost();
    });
    await page.draw({ active: true });
    await page.pass(60 * 60_000);
    expect(page.asked()).toEqual(['waiting', 'pulls']);
  });

  it('is asked again with a pull: the project, its layout and what is in sight now, the rest when it comes there', async () => {
    keepsLayouts(shown(TALL));
    page = newOverview({ width: 1000 });
    await page.draw();
    await page.isHigh(400);
    await page.scrollsTo(endOf(page));
    await page.scrollsTo(0);
    computer.asked = [];
    await page.pull();
    expect(page.onRefresh).toHaveBeenCalledTimes(1);
    expect(computer.callsOf('get-overview-layout')).toEqual([['p']]);
    expect(computer.callsOf('read-overview-source')).toEqual([['p', 'pulls', { force: true }]]);
    await page.scrollsTo(endOf(page));
    expect(page.asked()).toEqual(['pulls', 'runs']);
  });

  it('draws a widget out of sight with the time it had, and with the one it is when it comes back', async () => {
    keepsLayouts(shown(TALL));
    page = newOverview({ width: 1000 });
    const start = Date.now();
    page.reads({ pulls: ready({ parts: [part(pull(7, 'Add the cart', start - 60_000))] }), runs: ready({ parts: [] }) });
    await page.draw();
    await page.isHigh(400);
    expect(page.has('1m')).toBe(true);
    await page.scrollsTo(endOf(page));
    await page.pass(10 * 60_000);
    expect(page.has('1m')).toBe(true);
    await page.scrollsTo(0);
    expect(page.has('1m')).toBe(false);
    expect(page.has('11m')).toBe(true);
  });
});

describe('a press on a widget', () => {
  it('acts on the project of the page, and reads again what it changed', async () => {
    keepsLayouts(shown([item('todos', 0, 0, 4, 8)]));
    const plan = (done: boolean) => ready({ plan: { phases: [], done: 0, total: 0, next: null }, todos: [{ id: 'a', line: 1, text: 'Write the guide', done }], store: 'db', closers: {}, weeks: [], since: null });
    page = newOverview({ project: projectOf({ id: 'other' }) });
    page.reads({ plan: plan(false) });
    computer.answers({
      'apply-plan-ops': () => {
        page.reads({ plan: plan(true) });
        return { ok: true };
      },
    });
    await page.draw();
    await page.isHigh(800);
    await page.tap('Write the guide');
    await page.pass(1000);
    expect(computer.callsOf('apply-plan-ops')).toEqual([['other', [{ op: 'set_done', id: 'a', done: true }]]]);
    expect(page.has('Write the guide')).toBe(false);
  });

  it('opens the tab of the widget, where its tab can be opened', async () => {
    keepsLayouts();
    page = newOverview();
    await page.draw();
    await page.tap('Open Plan');
    expect(page.onSelectTab.mock.calls).toEqual([['plan']]);
  });

  it('starts a session on a todo with the CLI that is chosen, and shows it', async () => {
    keepsLayouts(shown([item('todos', 0, 0)]));
    page = newOverview();
    const todo = { id: 't', text: 'Write the invoice', line: 0, done: false, archivedAt: null };
    const plan = { plan: { phases: [], done: 0, total: 0, next: null }, todos: [todo], hasPlan: true, hasTracker: true, hasTodos: true, store: 'db', closers: {}, weeks: [], since: null };
    page.reads({ plan: ready(plan) });
    computer.answers({
      'get-harnesses': () => [{ id: 'claude', label: 'Claude Code', enabled: true }],
      'get-project-plan': () => plan,
      'launch-session': () => ({ sessionId: 'new' }),
    });
    await page.draw();
    await page.isHigh(800);
    await page.tap('Start: Write the invoice');
    await page.pass(0);
    expect(computer.callsOf('launch-session')).toEqual([]);
    await page.tap('Claude Code in Shop');
    await page.pass(1000);
    expect(computer.callsOf('launch-session')).toEqual([[expect.objectContaining({ mode: 'new', runtime: 'claude', projectId: 'p', planItem: { file: 'todos', itemText: 'Write the invoice' } })]]);
    expect(jest.mocked(router.push)).toHaveBeenLastCalledWith({ pathname: '/session/[id]', params: { id: 'new', tab: 'terminal' } });
  });

  it('asks which repository a pull request is for, when there are two', async () => {
    keepsLayouts(shown([item('actions', 0, 0)]));
    page = newOverview();
    computer.offers('read-overview-source', 'get-overview-layout', 'get-project-forges', 'edit-pull-request');
    computer.answers({
      'get-project-forges': () => ({
        repositories: [
          { path: '/work/shop', github: true, gitlab: false },
          { path: '/work/api', github: false, gitlab: true },
        ],
      }),
    });
    await page.draw();
    await page.isHigh(800);
    await page.tap('Open a pull request');
    await page.pass(0);
    expect(page.has('Open a pull request in')).toBe(true);
    await page.tap('api · GitLab');
    expect(jest.mocked(router.push).mock.calls.at(-1)).toEqual([{ pathname: '/gitlab/new-mr', params: { projectId: 'p', folder: '/work/api' } }]);
    expect(page.has('Open a pull request in')).toBe(false);
  });
});

describe('the Overview tab of a project', () => {
  const tab = (more: { active?: boolean } = {}) => (
    <QueryClientProvider client={queryClient}>
      <OverviewTab project={projectOf()} active tabs={['overview']} now={NOW} run={async () => {}} onRename={() => {}} onRefresh={() => {}} onSelectTab={() => {}} {...more} />
    </QueryClientProvider>
  );

  it('is as it was before with a computer that has no widgets, and made of them with one that has', async () => {
    keepsLayouts();
    page = newOverview();
    computer.offers('get-project-plan');
    await page.screen.draw(tab());
    await page.pass(0);
    expect(page.has('Cart')).toBe(true);
    expect(page.has('Nothing scheduled.')).toBe(true);
    expect(computer.callsOf('get-overview-layout')).toEqual([]);
    await act(async () => {
      computer.offers('read-overview-source', 'get-overview-layout');
    });
    await page.pass(0);
    expect(page.has('Plan')).toBe(true);
    expect(page.has('Nothing scheduled.')).toBe(false);
  });
});
