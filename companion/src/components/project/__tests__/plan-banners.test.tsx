// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';

import { act } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';

import { computer } from '@/overview/testing/fake-connection';
import { projectOf } from '@/overview/testing/page';
import { newScreen } from '@/overview/testing/screen';
import type { ProjectPlan } from '@/projects/model';
import { queryClient } from '@/remote/query';
import { PlanTab } from '../tabs/PlanTab';

// A plan that is not in the computer's database yet: it is read, and the move is tried again. And the sessions that still
// write the old files after it.

let screen: ReturnType<typeof newScreen>;
const phase = { title: 'Phase one', line: 0, headingDone: null, items: [{ text: 'First item', line: 1, done: false }], ticked: 0, done: false };
const inFiles = { plan: { phases: [phase], done: 0, total: 1, next: phase }, todos: [{ text: 'Write docs', line: 0, done: false }], hasPlan: true, hasTracker: true, hasTodos: true, store: 'files', migrationError: 'plan-tracker.md is locked.' } as unknown as ProjectPlan;
const inDatabase = { ...inFiles, store: 'db', migrationError: null } as ProjectPlan;
const session = { sessionId: 's1', summary: 'Old habits', projectPath: '/w' };

const onChanged = jest.fn();
const draw = (plan: ProjectPlan, id = 'p') =>
  screen.draw(
    <QueryClientProvider client={queryClient}>
      <PlanTab project={{ ...projectOf(), id, sessions: [session] } as never} part="plan" plan={plan} loading={false} onChanged={onChanged} onRefresh={() => {}} />
    </QueryClientProvider>,
  );
const says = (words: string) => screen.texts().some((text) => text.includes(words));
const wrote = (...args: unknown[]) =>
  act(async () => {
    computer.tells('project-plan-straggler' as never, ...args);
  });

beforeEach(() => {
  jest.useFakeTimers();
  onChanged.mockClear();
  computer.reset();
  queryClient.clear();
  computer.offers('apply-plan-ops', 'retry-plan-migration');
  computer.answers({ 'retry-plan-migration': () => ({ ok: true }) });
  screen = newScreen();
});

afterEach(async () => {
  await act(async () => computer.changes());
  await screen.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a plan that could not be moved', () => {
  it('says why, and is only read', async () => {
    await draw(inFiles);
    expect(says('could not move this plan into its database yet')).toBe(true);
    expect(says('plan-tracker.md is locked.')).toBe(true);
    for (const row of ['Add a phase…', 'Add to the plan…', 'Add an item…']) expect(screen.has(row)).toBe(false);
    for (const box of screen.all(({ props }) => props.accessibilityRole === 'checkbox')) expect(box.props.accessibilityState).toMatchObject({ disabled: true });
    await screen.longPress('First item');
    expect(screen.has('Start a session on this')).toBe(true);
    expect(screen.has('Edit…')).toBe(false);
  });

  it('offers no first item when its files hold none', async () => {
    await draw({ ...inFiles, plan: { phases: [], done: 0, total: 0, next: null }, hasTracker: false } as never);
    expect(says('No plan tracker yet.')).toBe(true);
    expect(says('add the first')).toBe(false);
  });

  it('is moved again when asked, and read after it', async () => {
    await draw(inFiles);
    await screen.tap('Retry');
    expect(computer.callsOf('retry-plan-migration')).toEqual([['p']]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    await draw(inDatabase);
    expect(screen.has('Retry')).toBe(false);
  });

  it('says when it could not be moved again', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    computer.answers({ 'retry-plan-migration': () => ({ error: 'Still locked' }) });
    await draw(inFiles);
    await screen.tap('Retry');
    expect(alert).toHaveBeenCalledWith('The plan could not be moved', 'Still locked');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('is moved at the computer when it is an older one', async () => {
    computer.offers('apply-plan-ops');
    await draw(inFiles);
    expect(says('could not move this plan')).toBe(true);
    expect(screen.has('Retry')).toBe(false);
  });
});

describe('the sessions that still write the old files', () => {
  it('are named in their project, once each, until the note is dismissed', async () => {
    await wrote('p', { file: 'todos.md', sessionId: 's1' });
    await wrote('p', { file: 'todos.md', sessionId: 's1' });
    await wrote('p', { file: 'plan-tracker.md', sessionId: null });
    await draw(inDatabase, 'q');
    expect(says('still writes')).toBe(false);
    await draw(inDatabase);
    expect(says('Old habits still writes todos.md. A session still writes plan-tracker.md. Axiboard reads it into the plan')).toBe(true);
    await screen.tap('Dismiss');
    expect(says('still writes')).toBe(false);
  });

  it('are those of the computer in use', async () => {
    await wrote('p', { file: 'todos.md', sessionId: 's1' });
    await wrote('p', null);
    await act(async () => computer.changes());
    await draw(inDatabase);
    expect(says('still writes')).toBe(false);
  });
});
