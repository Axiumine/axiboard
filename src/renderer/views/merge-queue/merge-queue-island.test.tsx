// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isMounted, unmountIsland } from '../../app/mount';
import { renderMergeQueueTab } from './merge-queue-island';
import { installQueueApi, offState, project, removeQueueApi, settle, stateOf } from './merge-queue.scenarios';

let body: HTMLElement;

beforeEach(() => {
  body = document.createElement('div');
  document.body.append(body);
});

afterEach(() => {
  unmountIsland(body, { sync: true });
  body.remove();
  removeQueueApi();
});

describe('renderMergeQueueTab', () => {
  test('mounts the tab at once, styled as the Factory tab, and draws it anew', async () => {
    installQueueApi();
    renderMergeQueueTab(project, body);
    expect(isMounted(body)).toBe(true);
    expect(body.textContent).toContain('Loading the merge queue...');
    await settle();
    expect(body.classList.contains('fx-body')).toBe(true);
    // What was read shows at once when the page draws the tab again.
    renderMergeQueueTab(project, body);
    expect(body.querySelectorAll('.fx-tab-root')).toHaveLength(1);
    expect(body.textContent).toContain('Merge queue of shop');
  });

  test('says why the queue cannot be read, and reads it again', async () => {
    const { api } = installQueueApi({ getMergeQueue: vi.fn().mockResolvedValue({ error: 'The database is closed.' }) });
    renderMergeQueueTab({ ...project, id: 'p2' }, body);
    await settle();
    expect(body.querySelector('[role="alert"]')?.textContent).toContain('The database is closed.');
    api.getMergeQueue.mockResolvedValue(stateOf());
    body.querySelector('button')?.click();
    await settle();
    expect(body.textContent).toContain('Merge queue of shop');
  });

  test('a queue that is off shows the screen to turn it on', async () => {
    installQueueApi({ getMergeQueue: vi.fn().mockResolvedValue(offState()) });
    renderMergeQueueTab({ ...project, id: 'p4' }, body);
    await settle();
    expect(body.querySelector('[aria-label="Turn on the merge queue"]')).not.toBeNull();
  });

  test('says when there is no queue here', async () => {
    renderMergeQueueTab({ ...project, id: 'p3' }, body);
    await settle();
    expect(body.textContent).toContain('The merge queue is not available here.');
  });
});
