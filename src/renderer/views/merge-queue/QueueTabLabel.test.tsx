// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { installQueueApi, itemOf, offState, removeQueueApi, settle, stateOf } from './merge-queue.scenarios';
import { QueueTabLabel } from './QueueTabLabel';

afterEach(removeQueueApi);

const label = (): string | null => screen.getByTestId('label').textContent;
const show = (): void => {
  render(
    <span data-testid="label">
      <QueueTabLabel projectId="p1" />
    </span>,
  );
};

describe('the tab label', () => {
  test('counts what waits for the user, and follows the changes of this project', async () => {
    const { api, fire } = installQueueApi({ getMergeQueue: vi.fn().mockResolvedValue(offState()) });
    show();
    await settle();
    expect(label()).toBe('Queue');
    api.getMergeQueue.mockResolvedValue(stateOf({ items: [itemOf('a', { state: 'rejected' })] }));
    fire('changed', 'other');
    expect(api.getMergeQueue).toHaveBeenCalledTimes(1);
    fire('changed', 'p1');
    await settle();
    expect(label()).toBe('Queue1');
    expect(screen.getByLabelText('1 waiting for you')).toBeTruthy();
  });

  test.each([
    ['an error', vi.fn().mockResolvedValue({ error: 'no' })],
    ['no answer', vi.fn().mockResolvedValue(undefined)],
    ['a failed call', vi.fn().mockRejectedValue(new Error('down'))],
  ])('is Queue alone on %s', async (_what, getMergeQueue) => {
    installQueueApi({ getMergeQueue });
    show();
    await settle();
    expect(label()).toBe('Queue');
  });

  test('is Queue alone where window.api has no queue', () => {
    show();
    expect(label()).toBe('Queue');
  });
});
