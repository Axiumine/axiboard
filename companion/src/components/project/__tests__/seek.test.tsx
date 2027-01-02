// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act, useRef, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance, type ViewInstance } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { FactoryJobsSection } from '@/components/factory/FactoryJobsSection';
import { seekJob, useJobStore } from '@/factory/job-store';
import { makeJob, makeState } from '@/factory/testing/jobs';
import { computer } from '@/overview/testing/fake-connection';
import { projectOf } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import type { Phase, ProjectPlan } from '@/projects/model';
import { keepShowsArchived } from '@/projects/plan';
import { useProjectUiStore } from '@/projects/ui-store';
import { queryClient } from '@/remote/query';
import { PlanSection } from '../PlanSection';
import { useReveal } from '../useReveal';

// What a widget of the Overview asks another tab to show: the tab opens it, scrolls to it once, and then the user is free.

const scrollTo = jest.fn<(to: object) => void>();
let screen: ReturnType<typeof newScreen>;

function Tab({ children }: { children: (reveal: (row: ViewInstance) => void) => ReactNode }) {
  const scroll = useRef({ scrollTo } as unknown as ScrollViewInstance);
  const { content, reveal } = useReveal(scroll);
  return (
    <QueryClientProvider client={queryClient}>
      <ScrollView>
        <View ref={content} collapsable={false}>
          {children(reveal)}
        </View>
      </ScrollView>
    </QueryClientProvider>
  );
}
/** Every row gets its place, as after the first drawing; each is 500 under the top. */
const layOut = () =>
  act(async () => {
    for (const { props } of screen.all(({ props: { onLayout } }) => typeof onLayout === 'function')) props.onLayout({ persist: () => {}, nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 40 } } });
  });
const wait = () => screen.pass(0);

beforeEach(() => {
  jest.useFakeTimers();
  computer.reset();
  queryClient.clear();
  scrollTo.mockClear();
  jest.mocked(View.prototype.measureLayout).mockImplementation((_to: unknown, done: (x: number, y: number, width: number, height: number) => void) => done(0, 500, 300, 40));
  useJobStore.setState({ open: {}, forms: {}, views: {}, writing: {}, asking: {}, asked: {} });
  useProjectUiStore.setState({ byProject: {} } as never);
  screen = newScreen();
});

afterEach(async () => {
  await screen.clear();
  jest.useRealTimers();
});

describe('a phase of the plan', () => {
  const phase = (id: string, more: Partial<Phase> = {}): Phase => ({
    id,
    title: `Phase ${id}`,
    line: 0,
    headingDone: null,
    items: [{ id: `${id}1`, text: `Item of ${id}`, line: 0, done: false, archivedAt: null }],
    ticked: 0,
    done: false,
    archivedAt: null,
    ...more,
  });
  const data = {
    plan: { phases: [phase('a'), phase('b'), phase('old', { done: true, archivedAt: '2026-01-01T00:00:00.000Z' })], done: 0, total: 3, next: null },
    todos: [],
    hasPlan: true,
    hasTracker: true,
    hasTodos: true,
    store: 'db',
  } as unknown as ProjectPlan;
  const ask = (id: string) =>
    act(async () => {
      useProjectUiStore.getState().patch('p', { planPhase: { id } });
    });
  const draw = () => screen.draw(<Tab>{(reveal) => <PlanSection projectId="p" data={data} part="plan" onChanged={() => {}} onStart={() => {}} onReveal={reveal} onDeleted={() => {}} />}</Tab>);

  it('is unfolded and scrolled to, once', async () => {
    await ask('b');
    await draw();
    expect(screen.has('Item of b')).toBe(true);
    expect(screen.has('Item of a')).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
    await layOut();
    expect(scrollTo.mock.calls).toEqual([[{ y: expect.any(Number), animated: false }]]);
    expect((scrollTo.mock.calls[0]?.[0] as { y: number }).y).toBeGreaterThan(400);
    // Folded again by the user, it stays so.
    await screen.tap('Phase b');
    await layOut();
    expect(screen.has('Item of b')).toBe(false);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    // Asked for again, with its tab there already.
    await ask('b');
    expect(screen.has('Item of b')).toBe(true);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('is shown from the archive too', async () => {
    keepShowsArchived(false);
    await draw();
    await layOut();
    expect(screen.has('Phase old')).toBe(false);
    await ask('old');
    await layOut();
    expect(screen.has('Item of old')).toBe(true);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });
});

describe('a job of the factory', () => {
  const jobs = [makeJob({ id: 'asks', title: 'Asks', stage: 'needs-info', question: 'Which one?' }), makeJob({ id: 'spec', title: 'Waits', stage: 'needs-human', humanReason: 'spec-review' }), makeJob({ id: 'runs', title: 'Runs', stage: 'build' })];
  const draw = async () => {
    computer.offers('read-factory-job-file');
    computer.answers({ 'read-factory-job-file': () => ({ names: [], text: 'What it will do', truncated: false }) });
    await screen.draw(<Tab>{(reveal) => <FactoryJobsSection project={projectOf()} state={makeState({ projectId: 'p', jobs })} now={0} full onReveal={reveal} />}</Tab>);
    await wait();
    await layOut();
  };
  const ask = async (...asked: Parameters<typeof seekJob>) => {
    await act(async () => {
      seekJob(...asked);
    });
    await layOut();
    await wait();
  };
  const isSpecOpen = () => screen.texts().some((text) => text.includes('What it will do'));

  it('has its spec open, the jobs in sight, and is scrolled to once', async () => {
    await draw();
    expect(isSpecOpen()).toBe(false);
    await ask('p', { jobId: 'spec', at: 'spec' });
    expect(useJobStore.getState()).toMatchObject({ open: { p: null }, views: { p: 'jobs' }, asked: { p: null } });
    expect(isSpecOpen()).toBe(true);
    await layOut();
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('has the box of its answer open, with the words that were there', async () => {
    await draw();
    await ask('p', { jobId: 'asks', at: 'answer' });
    const box = () => useJobStore.getState().writing.p;
    expect(box()).toMatchObject({ job: { id: 'asks' }, mode: 'answer', text: '' });
    expect(screen.all(({ type }) => type === 'TextInput')).toHaveLength(1);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    act(() => useJobStore.getState().say('p', 'The second'));
    await ask('p', { jobId: 'asks', at: 'answer' });
    expect(box()?.text).toBe('The second');
    // Words for another job are not taken for its answer.
    act(() => useJobStore.getState().write('p', { job: { id: 'runs', stage: 'build' }, mode: 'feedback', owner: 'list', text: 'For another' }));
    await ask('p', { jobId: 'asks', at: 'answer' });
    expect(box()).toMatchObject({ job: { id: 'asks' }, text: '' });
  });

  it('opens on its own, without a place, and the other projects stay as they were', async () => {
    await draw();
    await ask('q', { jobId: 'runs' });
    expect(useJobStore.getState().open).toEqual({ q: 'runs' });
    expect(scrollTo).not.toHaveBeenCalled();
    await ask('p', { jobId: 'runs' });
    expect(useJobStore.getState()).toMatchObject({ open: { p: 'runs', q: 'runs' }, asked: { p: null } });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(isSpecOpen()).toBe(false);
    expect(useJobStore.getState().writing).toEqual({});
  });
});
