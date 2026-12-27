// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { TimeoutError } from '@/remote/client';
import { longestAnswerMs, type SourceName } from '@axiboard/shared/overview/sources';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { knownAnswers, readKnownSources, readSourcesAgain, refreshSources, useSources } from '../queries';
import { fakeAppState } from '../testing/app-state';
import { computer } from '../testing/fake-connection';

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));

type Renderer = ReturnType<typeof createRoot>;
type Shown = { projectId?: string; names: readonly SourceName[]; inView?: boolean };

let app: ReturnType<typeof fakeAppState>;
let seen: WidgetInput['sources'] = {};
let roots: Renderer[] = [];

function Page({ projectId = 'p', names, inView = true }: Shown) {
  const answers = useSources(projectId, names, inView);
  useLayoutEffect(() => {
    seen = answers;
  });
  return null;
}

async function show(props: Shown, root = createRoot()): Promise<Renderer> {
  if (!roots.includes(root)) roots.push(root);
  await act(async () => {
    root.render(<Page {...props} />);
  });
  return root;
}

const pass = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const does = (what: () => unknown) =>
  act(async () => {
    await what();
  });

/** What was asked of the computer since the last time, as “plan” or “plan!” when it was forced. */
function asked(): string[] {
  const calls = computer.asked.filter(({ method }) => method === 'read-overview-source');
  computer.asked = [];
  return calls.map(({ params: [projectId, name, options] }) => `${projectId === 'p' ? '' : `${projectId}:`}${name}${(options as { force?: boolean }).force ? '!' : ''}`);
}

const goes = (state: 'active' | 'inactive' | 'background') => does(() => app.goes(state));

const ready = (value: unknown = {}) => ({ state: 'ready', value, readAt: Date.now() });

beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse('2026-05-04T10:00:00Z') });
  app = fakeAppState();
  computer.reset();
  computer.answers({ 'read-overview-source': () => ready() });
  seen = {};
});

afterEach(async () => {
  for (const root of roots)
    await act(async () => {
      root.unmount();
    });
  roots = [];
  // Another computer: nothing is left of the answers.
  computer.changes();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the sources of what is on screen', () => {
  it('are asked for once, by their names, with the time each may take', async () => {
    computer.answers({ 'read-overview-source': (_id: string, name: string) => ready(name) });
    await show({ names: ['plan', 'pulls'] });
    expect(computer.asked).toEqual([
      { method: 'read-overview-source', params: ['p', 'plan', { force: false }], timeoutMs: longestAnswerMs('now') + 10_000 },
      { method: 'read-overview-source', params: ['p', 'pulls', { force: false }], timeoutMs: longestAnswerMs('network') + 10_000 },
    ]);
    expect(seen.plan).toMatchObject({ state: 'ready', value: 'plan' });
    // One more widget of the same source, and one of another.
    asked();
    await show({ names: ['plan', 'pulls', 'waiting'] }, roots[0]);
    expect(asked()).toEqual(['waiting']);
  });

  it('are not asked for in a tab that is not in view, nor for what an event says there', async () => {
    const root = await show({ names: ['plan'], inView: false });
    await does(() => computer.tells('overview-source-changed', 'p', ['plan']));
    await pass(10 * 60_000);
    expect(asked()).toEqual([]);
    await show({ names: ['plan'] }, root);
    expect(asked()).toEqual(['plan']);
    // Left and looked at again: an event may have been missed.
    await show({ names: ['plan'], inView: false }, root);
    await show({ names: ['plan'] }, root);
    expect(asked()).toEqual(['plan']);
  });

  it('are read again when the computer says so: only the ones it names, of that project', async () => {
    await show({ names: ['plan', 'waiting'] });
    asked();
    await does(() => computer.tells('overview-source-changed', 'another', ['plan']));
    await does(() => computer.tells('overview-layout-changed', 'p'));
    expect(asked()).toEqual([]);
    await does(() => computer.tells('overview-source-changed', 'p', ['plan', 'sessions']));
    expect(asked()).toEqual(['plan']);
    // Of every project.
    await does(() => computer.tells('overview-source-changed', null, ['waiting']));
    expect(asked()).toEqual(['waiting']);
  });

  it('of the network are read again every 5 minutes while they are in view', async () => {
    const root = await show({ names: ['pulls', 'plan'] });
    asked();
    await pass(4 * 60_000);
    expect(asked()).toEqual([]);
    await pass(60_000);
    expect(asked()).toEqual(['pulls']);
    await show({ names: ['pulls', 'plan'], inView: false }, root);
    await pass(11 * 60_000);
    expect(asked()).toEqual([]);
  });

  it('are not asked for in the background; coming back reads what changed, and what is older than a minute', async () => {
    await show({ names: ['plan', 'waiting'] });
    asked();
    await goes('background');
    await does(() => computer.tells('overview-source-changed', 'p', ['plan']));
    expect(asked()).toEqual([]);
    await goes('active');
    expect(asked()).toEqual(['plan']);
    await goes('background');
    await pass(61_000);
    expect(asked()).toEqual([]);
    await goes('active');
    expect(asked().sort()).toEqual(['plan', 'waiting']);
    // A passing moment, as when a notification is pulled down.
    await goes('inactive');
    await goes('active');
    expect(asked()).toEqual([]);
  });

  it('stay as they were without a connection, and are all read when it is back', async () => {
    await show({ names: ['plan', 'waiting'] });
    asked();
    await does(() => computer.lost());
    await pass(10 * 60_000);
    expect(asked()).toEqual([]);
    expect(seen.plan).toMatchObject({ state: 'ready', value: {} });
    await does(() => computer.offers('read-overview-source'));
    expect(asked().sort()).toEqual(['plan', 'waiting']);
  });

  it('do not fail when the connection goes while they are read', async () => {
    let refuse: (error: Error) => void = () => undefined;
    computer.answers({
      'read-overview-source': () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    });
    await show({ names: ['plan'] });
    await does(() => {
      computer.lost();
      refuse(new Error('The connection was lost'));
    });
    expect(seen.plan).toBeUndefined();
    computer.answers({ 'read-overview-source': () => ready('back') });
    await does(() => computer.offers('read-overview-source'));
    expect(seen.plan).toMatchObject({ state: 'ready', value: 'back' });
  });

  it('say why they could not be read, over the last answer', async () => {
    computer.answers({
      'read-overview-source': () => {
        throw new TimeoutError('read-overview-source took too long');
      },
    });
    await show({ names: ['plan'] });
    expect(seen.plan).toEqual({ state: 'error', message: 'The computer took too long to answer.' });
    computer.answers({ 'read-overview-source': () => ready('read') });
    await does(() => readSourcesAgain('p', ['plan']));
    const { readAt } = seen.plan as { readAt: number };
    computer.answers({
      'read-overview-source': () => {
        throw new Error('The database is locked');
      },
    });
    await does(() => readSourcesAgain('p', ['plan']));
    expect(seen.plan).toEqual({ state: 'error', message: 'The database is locked', last: { value: 'read', readAt } });
  });

  it('go with the computer they were read from', async () => {
    await show({ names: ['plan'] });
    const old = await show({ projectId: 'old', names: ['plan'] });
    await act(async () => {
      old.unmount();
    });
    asked();
    let isAnswered = false;
    computer.answers({
      'read-overview-source': () =>
        new Promise((resolve) => {
          if (isAnswered) resolve(ready('other'));
        }),
    });
    await does(() => computer.changes());
    expect(seen.plan).toBeUndefined();
    expect(asked()).toEqual(['plan']);
    expect(knownAnswers('old')).toBeUndefined();
    isAnswered = true;
  });
});

describe('sources read again on purpose', () => {
  it('are forced, and only of a project that was looked at when nobody asked for them', async () => {
    await does(() => readKnownSources('p', ['plan']));
    expect(knownAnswers('p')).toBeUndefined();
    expect(asked()).toEqual([]);
    await show({ names: ['plan'] });
    asked();
    await does(() => readKnownSources('p', ['plan', 'waiting']));
    expect(asked()).toEqual(['plan!', 'waiting!']);
    expect(Object.keys(knownAnswers('p') ?? {}).sort()).toEqual(['plan', 'waiting']);
    await does(() => readSourcesAgain('elsewhere', ['plan']));
    expect(asked()).toEqual(['elsewhere:plan!']);
  });

  it('with a pull: what is on screen now, the rest when it comes there', async () => {
    const root = await show({ names: ['plan', 'waiting'] });
    await show({ names: ['plan'] }, root);
    asked();
    await does(() => refreshSources('p', { onScreen: ['plan'], all: ['plan', 'waiting', 'sessions'] }));
    expect(asked()).toEqual(['plan!']);
    await show({ names: ['plan', 'waiting'] }, root);
    expect(asked()).toEqual(['waiting']);
  });

  it('with a pull that ends at once when all have answered, and after 10 seconds when one has not', async () => {
    await show({ names: ['plan', 'pulls'] });
    let hasEnded = false;
    const pull = () => {
      hasEnded = false;
      void refreshSources('p', { onScreen: ['plan', 'pulls'], all: ['plan', 'pulls'] }).then(() => {
        hasEnded = true;
      });
    };
    await does(pull);
    expect(hasEnded).toBe(true);

    let answer: (value: unknown) => void = () => undefined;
    computer.answers({
      'read-overview-source': (_id: string, name: string) =>
        name === 'pulls'
          ? new Promise((resolve) => {
              answer = resolve;
            })
          : ready(),
    });
    await does(pull);
    await pass(9_900);
    expect(hasEnded).toBe(false);
    await pass(200);
    expect(hasEnded).toBe(true);
    // The read goes on, and what it brings is shown.
    await does(() => answer(ready('late')));
    expect(seen.pulls).toMatchObject({ state: 'ready', value: 'late' });
  });
});
