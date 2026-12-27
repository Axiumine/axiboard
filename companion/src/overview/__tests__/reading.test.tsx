// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';
import { QueryClientProvider } from '@tanstack/react-query';

import { ScreenShown } from '@/layout/shown';
import { queryClient } from '@/remote/query';
import type { SourceName } from '@axiboard/shared/overview/sources';
import { useGoneRow } from '../gone-rows';
import { overviewLayoutKey } from '../keys';
import { useHasWidgets, useLayout } from '../layout-queries';
import { useNow } from '../now';
import { readSourcesAgain } from '../queries';
import { fakeAppState } from '../testing/app-state';
import { computer } from '../testing/fake-connection';
import { useProjectVisit } from '../visit';

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('expo-router', () => ({ useIsFocused: () => true }));

let app: ReturnType<typeof fakeAppState>;
let root: ReturnType<typeof createRoot>;

const draw = (what: ReactElement) =>
  act(async () => {
    root.render(what);
  });
const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const does = (what: () => unknown) =>
  act(async () => {
    await what();
  });

beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-05-04T10:00:00Z') });
  app = fakeAppState();
  computer.reset();
  root = createRoot();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  queryClient.clear();
  computer.changes();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the layout of a project', () => {
  let read: ReturnType<typeof useLayout>;
  let hasWidgets: boolean;

  function Page({ inView = true }: { inView?: boolean }) {
    read = useLayout('p', inView);
    hasWidgets = useHasWidgets();
    return null;
  }
  const page = (inView?: boolean) => (
    <QueryClientProvider client={queryClient}>
      <Page {...(inView !== undefined && { inView })} />
    </QueryClientProvider>
  );
  const LAYOUT = { layout: { version: 1, items: [] }, scope: 'global', hasChoice: false };

  it('is read when it comes in view, and stays when it cannot be read again', async () => {
    computer.answers({ 'get-overview-layout': () => LAYOUT });
    await draw(page(false));
    expect(read.state).toBe('reading');
    expect(computer.asked).toEqual([]);
    await draw(page());
    await pass(0);
    expect(computer.callsOf('get-overview-layout')).toEqual([['p']]);
    expect(read).toMatchObject({ state: 'ready', answer: LAYOUT, isReading: false });

    computer.answers({ 'get-overview-layout': () => ({ error: 'The database is busy' }) });
    await does(() => {
      void queryClient.invalidateQueries({ queryKey: overviewLayoutKey('p') });
    });
    await pass(60_000);
    expect(computer.callsOf('get-overview-layout').length).toBeGreaterThan(1);
    expect(read).toMatchObject({ state: 'ready', answer: LAYOUT });
  });

  it('says why it cannot be read, and is read again when asked', async () => {
    computer.answers({ 'get-overview-layout': () => ({ error: 'The database is busy' }) });
    await draw(page());
    await pass(60_000);
    expect(read).toMatchObject({ state: 'error', message: 'The database is busy' });
    computer.answers({ 'get-overview-layout': () => LAYOUT });
    await does(() => {
      void read.readAgain();
    });
    await pass(0);
    expect(read.state).toBe('ready');
  });

  it('waits for the connection', async () => {
    computer.lost();
    await draw(page());
    await pass(60_000);
    expect(read.state).toBe('reading');
    expect(computer.asked).toEqual([]);
    computer.answers({ 'get-overview-layout': () => LAYOUT });
    await does(() => computer.offers('read-overview-source'));
    await pass(0);
    expect(read.state).toBe('ready');
  });

  it('has widgets as the last computer said, while there is none', async () => {
    computer.lost();
    await draw(page());
    expect(hasWidgets).toBe(true);
    await does(() => computer.offers('get-overview-layout'));
    expect(hasWidgets).toBe(false);
    await does(() => computer.lost());
    expect(hasWidgets).toBe(false);
    await does(() => computer.offers('get-overview-layout', 'read-overview-source'));
    expect(hasWidgets).toBe(true);
    await does(() => computer.lost());
    expect(hasWidgets).toBe(true);
  });
});

describe('a visit to a project', () => {
  function Visit({ id }: { id: string | null }) {
    useProjectVisit(id);
    return null;
  }
  const visit = (id: string | null, isShown = true) => (
    <ScreenShown.Provider value={isShown}>
      <Visit id={id} />
    </ScreenShown.Provider>
  );
  const told = () => {
    const calls = computer.callsOf('see-project').map(([id, inView]) => `${id}:${inView}`);
    computer.asked = [];
    return calls;
  };

  beforeEach(() => {
    computer.offers('see-project');
    computer.answers({ 'see-project': () => ({ ok: true }) });
  });

  it('is told when the page comes in view, each minute, and when it is left', async () => {
    await draw(visit('p'));
    expect(told()).toEqual(['p:true']);
    await pass(125_000);
    expect(told()).toEqual(['p:true', 'p:true']);
    await draw(visit('q'));
    expect(told()).toEqual(['p:false', 'q:true']);
    await draw(visit('q', false));
    expect(told()).toEqual(['q:false']);
    await pass(300_000);
    expect(told()).toEqual([]);
    await draw(visit(null));
    expect(told()).toEqual([]);
  });

  it('ends in the background and begins again in front', async () => {
    await draw(visit('p'));
    told();
    await does(() => app.goes('background'));
    expect(told()).toEqual(['p:false']);
    await pass(300_000);
    expect(told()).toEqual([]);
    await does(() => app.goes('active'));
    expect(told()).toEqual(['p:true']);
  });

  it('is not told to a computer that does not know it, and one that fails is no matter', async () => {
    computer.offers('read-overview-source');
    await draw(visit('p'));
    await pass(125_000);
    expect(told()).toEqual([]);
    computer.answers({
      'see-project': () => {
        throw new Error('busy');
      },
    });
    await does(() => computer.offers('see-project'));
    await pass(60_000);
    expect(told()).toEqual(['p:true', 'p:true']);
  });
});

describe('a row that is gone once its screen is read', () => {
  type Gone = Parameters<typeof useGoneRow>[1] & { projectId?: string; isGone?: boolean };
  function Screen({ projectId = 'p', isGone = true, ...row }: Gone) {
    useGoneRow(projectId, row, isGone);
    return null;
  }
  const part = (items: unknown[], repoPath = '/work/shop') => ({ key: repoPath, repoPath, name: 'shop', service: 'github', items, total: items.length, readAt: 1 });
  const VALUES: Partial<Record<SourceName, unknown>> = {
    pulls: { parts: [part([{ number: 1 }, { number: 2 }])] },
    mine: {
      parts: [
        part([
          { number: 1, role: 'author' },
          { number: 3, role: 'merged' },
        ]),
      ],
    },
    gitlab: { parts: [part([{ number: 5 }])] },
    overlaps: { parts: [part([{ first: { number: 2 }, second: { number: 1 } }])] },
    issues: { parts: [part([{ number: 1 }])] },
    myIssues: { parts: [part([{ number: 9 }])] },
    runs: { parts: [part([{ id: 1 }])] },
    health: { parts: [part([{ runs: [{ id: 70 }, { id: 71 }] }])] },
    deployments: { parts: [part([{ runId: 71 }, { runId: null }])] },
  };

  const reads = () => computer.callsOf('read-overview-source').map(([, name]) => name);

  it('is read again where it is still listed, and nowhere else', async () => {
    computer.answers({ 'read-overview-source': (_id: string, name: SourceName) => ({ state: 'ready', value: VALUES[name], readAt: Date.now() }) });
    await does(() => readSourcesAgain('p', Object.keys(VALUES) as SourceName[]));
    const at = { repoPath: '/work/shop' };
    const cases: [Gone, SourceName[]][] = [
      [{ kind: 'pull', ...at, id: 1 }, ['pulls', 'mine', 'overlaps']],
      // It is listed as merged because it is.
      [{ kind: 'pull', ...at, id: 3 }, []],
      [{ kind: 'pull', ...at, id: 5 }, ['gitlab']],
      [{ kind: 'issue', ...at, id: 1 }, ['issues']],
      [{ kind: 'issue', ...at, id: 9 }, ['myIssues']],
      [{ kind: 'run', ...at, id: 71 }, ['health', 'deployments']],
      [{ kind: 'run', ...at, id: 1 }, ['runs']],
      [{ kind: 'pull', repoPath: '/work/other', id: 1 }, []],
      [{ kind: 'pull', ...at, id: 1, isGone: false }, []],
      [{ kind: 'pull', ...at, id: 1, projectId: 'other' }, []],
    ];
    for (const [row, names] of cases) {
      computer.asked = [];
      await draw(<Screen key={JSON.stringify(row)} {...row} />);
      expect([row, reads()]).toEqual([row, names]);
    }
  });
});

it('gives the time while it is on, every half a minute, and at once when it is turned on again', async () => {
  let now = 0;
  function Clock({ isOn }: { isOn: boolean }) {
    now = useNow(isOn);
    return null;
  }
  const start = Date.now();
  await draw(<Clock isOn />);
  await pass(30_000);
  expect(now).toBe(start + 30_000);
  await draw(<Clock isOn={false} />);
  await pass(300_000);
  expect(now).toBe(start + 30_000);
  await draw(<Clock isOn />);
  expect(now).toBe(start + 330_000);
});
