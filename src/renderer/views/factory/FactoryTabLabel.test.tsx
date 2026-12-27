// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { makeJob } from './factory.scenarios';
import { FactoryTabLabel } from './FactoryTabLabel';
import { installApi, restoreApi, stateOf } from './panels.scenarios';

afterEach(restoreApi);

type Listener = (projectId: string) => void;

function setup(answer: unknown) {
  let listener: Listener | null = null;
  const getFactoryState = vi.fn().mockResolvedValue(answer);
  installApi({
    getFactoryState,
    onFactoryChanged: vi.fn((callback: Listener) => {
      listener = callback;
      return () => undefined;
    }),
  });
  const view = render(
    <span data-testid="label">
      <FactoryTabLabel projectId="p1" />
    </span>,
  );
  return {
    getFactoryState,
    view,
    fire: (id: string): void => {
      act(() => {
        listener?.(id);
      });
    },
  };
}

const waiting = (n: number) => Array.from({ length: n }, (_, index) => makeJob({ id: `00${index}-job`, stage: 'needs-human', humanReason: 'gate' }));
const label = (): string => screen.getByTestId('label').textContent;

describe('the tab label', () => {
  test('is Factory alone when no job needs the user', async () => {
    const { getFactoryState } = setup(stateOf({ jobs: [makeJob()] }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(getFactoryState).toHaveBeenCalledWith('p1');
    expect(label()).toBe('Factory');
  });

  test('counts the jobs that need the user, and follows the changes of this project', async () => {
    const { getFactoryState, fire } = setup(stateOf({ jobs: waiting(2) }));
    expect(await screen.findByTitle('Jobs that need you')).toBeTruthy();
    expect(label()).toBe('Factory2');
    getFactoryState.mockResolvedValue(stateOf({ jobs: waiting(3) }));
    fire('other');
    expect(getFactoryState).toHaveBeenCalledTimes(1);
    fire('p1');
    expect(await screen.findByText('3')).toBeTruthy();
  });

  test('counts the jobs that are ready for the user too: a pull request or a branch to merge', async () => {
    const ready = [makeJob({ id: 'a', stage: 'pr-ready' }), makeJob({ id: 'b', stage: 'pr-ready', pr: { number: 2, url: 'https://example.test/pr/2' } })];
    setup(stateOf({ jobs: [...waiting(1), ...ready] }));
    expect(await screen.findByTitle('Jobs that need you')).toHaveTextContent('3');
  });

  test('is Factory alone on an error answer or a failed call', async () => {
    const { getFactoryState, fire } = setup({ error: 'no' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(label()).toBe('Factory');
    getFactoryState.mockRejectedValue(new Error('down'));
    fire('p1');
    expect(label()).toBe('Factory');
  });

  test('is Factory alone where window.api has no factory (an old test page)', () => {
    installApi({});
    render(
      <span data-testid="label">
        <FactoryTabLabel projectId="p1" />
      </span>,
    );
    expect(label()).toBe('Factory');
  });

  test('is Factory alone where there is no window.api at all', () => {
    restoreApi();
    render(
      <span data-testid="label">
        <FactoryTabLabel projectId="p1" />
      </span>,
    );
    expect(label()).toBe('Factory');
  });
});
