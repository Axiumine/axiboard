// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Update memory.md" and "Restore memory.md" in the bar of the tab: nothing of them while the project's switch is off, what a press
// asks of the app, the question before a restore, and what is said when something could not be done.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ALL_ON, installApi, makeOverview, makeProject } from './activity.scenarios';

const opened = vi.hoisted(() => ({ started: vi.fn() }));
vi.mock('./openers', () => ({ openStartedSession: opened.started, scheduleReview: vi.fn() }));
const confirm = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('../../ui/form-dialog', async (importOriginal) => ({ ...(await importOriginal<object>()), confirmDestructive: confirm.ask }));

import { ActivityBar } from './ActivityBar';
import { MemoryButtons, SAME_AS_COPIES, restoreQuestion } from './MemoryButtons';

const COPY = { name: 'memory-before-update-20261220-100000000.md', at: '2026-12-20T10:00:00.000Z', lines: 1 };
const STATE = { lines: 3, hash: 'abc', copies: 1, copy: COPY };

let restore: () => void = () => undefined;
const getActivityMemory = vi.fn();
const startMemoryUpdate = vi.fn();
const restoreMemory = vi.fn();
beforeEach(() => {
  opened.started.mockReset();
  confirm.ask.mockReset().mockResolvedValue(true);
  getActivityMemory.mockReset().mockResolvedValue(STATE);
  startMemoryUpdate.mockReset().mockResolvedValue({ sessionId: 'new1' });
  restoreMemory.mockReset().mockResolvedValue({ saved: 'memory-before-restore-1.md' });
  restore = installApi({ getActivityMemory, startMemoryUpdate, restoreMemory });
});
afterEach(() => restore());

const button = (name: string): HTMLElement => screen.getByRole('button', { name });
/** What a press or a first drawing asks for is answered before the test goes on. */
const settled = async (run: () => unknown): Promise<void> => {
  await act(async () => {
    await Promise.resolve(run());
  });
};
const press = (name: string): Promise<void> => settled(() => fireEvent.click(button(name)));
const show = (): Promise<void> => settled(() => render(<MemoryButtons projectId="p1" />));

describe('the bar', () => {
  const bar = (memory?: boolean) => render(<ActivityBar project={makeProject()} overview={makeOverview({ settings: { ...ALL_ON, review: false, ...(memory === undefined ? {} : { memory }) } })} period="month" onPeriod={vi.fn()} refreshing={false} />);

  test('has nothing of the memory, and asks nothing of it, while the switch is off or not there', () => {
    for (const memory of [undefined, false]) {
      const { unmount } = bar(memory);
      expect(screen.queryByRole('button', { name: /memory\.md/ })).toBeNull();
      unmount();
    }
    expect(getActivityMemory).not.toHaveBeenCalled();
  });

  test('has the buttons once it is on', async () => {
    await settled(() => bar(true));
    expect(button('Update memory.md')).toBeEnabled();
    expect(button('Restore memory.md')).toBeEnabled();
    expect(getActivityMemory).toHaveBeenCalledWith('p1');
  });
});

describe('Update memory.md', () => {
  test('starts the session and shows it, then looks at the copies again', async () => {
    getActivityMemory.mockResolvedValueOnce({ ...STATE, copies: 0, copy: null });
    await show();
    expect(screen.queryByRole('button', { name: 'Restore memory.md' })).toBeNull();
    fireEvent.click(button('Update memory.md'));
    expect(button('Starting...')).toBeDisabled();
    await waitFor(() => expect(button('Restore memory.md')).toBeEnabled());
    expect(startMemoryUpdate).toHaveBeenCalledWith('p1');
    expect(opened.started).toHaveBeenCalledWith('new1');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('says why it could not start, whether it is answered or thrown', async () => {
    startMemoryUpdate.mockResolvedValueOnce({ error: 'There is no memory.md to update yet.' }).mockRejectedValueOnce(new Error('The launcher is gone.'));
    await show();
    await press('Update memory.md');
    expect(screen.getByRole('alert').textContent).toBe('There is no memory.md to update yet.');
    await press('Update memory.md');
    expect(screen.getByRole('alert').textContent).toBe('The launcher is gone.');
    expect(opened.started).not.toHaveBeenCalled();
  });

  test('says so where there is no such call', async () => {
    restore();
    restore = installApi({});
    await show();
    await press('Update memory.md');
    expect(screen.getByRole('alert').textContent).toMatch(/not available/);
    Object.assign(window, { api: undefined });
    await press('Update memory.md');
    expect(screen.getByRole('alert').textContent).toMatch(/not available/);
  });
});

describe('Restore memory.md', () => {
  test('asks with the date and the lines, and does nothing on Cancel', async () => {
    confirm.ask.mockResolvedValueOnce(false);
    await show();
    await press('Restore memory.md');
    expect(confirm.ask).toHaveBeenCalledWith(restoreQuestion(STATE, COPY));
    expect(restoreQuestion(STATE, COPY)).toMatch(/^Replace memory\.md \(3 lines\) with the copy of Dec 20, \d\d:00 \(1 line\)\?/);
    expect(restoreQuestion({ ...STATE, lines: null }, COPY)).toMatch(/^memory\.md is not there\. Bring back the copy of Dec 20, \d\d:00 \(1 line\)\?$/);
    expect(restoreMemory).not.toHaveBeenCalled();
    expect(screen.queryByRole('status')).toBeNull();
  });

  test('puts back the copy that was asked about, and says where the old text is', async () => {
    await show();
    await press('Restore memory.md');
    expect(restoreMemory).toHaveBeenCalledWith('p1', COPY.name, 'abc');
    // A restore that worked is not told in the colour of a warning.
    expect(screen.getByRole('status')).toHaveClass('ac-muted');
    expect(screen.getByRole('status')).not.toHaveClass('ac-reason');
    expect(screen.getByRole('status').textContent).toBe('memory.md was restored. What it held is in .axiboard-backup/memory-before-restore-1.md.');
    restoreMemory.mockResolvedValueOnce({ saved: null });
    await press('Restore memory.md');
    expect(screen.getByRole('status').textContent).toBe('memory.md was restored.');
  });

  test('says why there is nothing to restore, or why it was not', async () => {
    await show();
    getActivityMemory.mockResolvedValueOnce({ ...STATE, copy: null });
    await press('Restore memory.md');
    expect(screen.getByRole('alert').textContent).toBe(SAME_AS_COPIES);
    expect(confirm.ask).not.toHaveBeenCalled();
    getActivityMemory.mockResolvedValueOnce({ error: 'memory.md is too large to copy.' });
    await press('Restore memory.md');
    expect(screen.getByRole('alert').textContent).toBe('memory.md is too large to copy.');
    restoreMemory.mockResolvedValueOnce({ error: 'memory.md changed while you were deciding. Try again.' });
    await press('Restore memory.md');
    expect(screen.getByRole('alert').textContent).toBe('memory.md changed while you were deciding. Try again.');
  });

  test('is not offered while the state cannot be read', async () => {
    getActivityMemory.mockRejectedValueOnce(new Error('gone'));
    await show();
    expect(screen.queryByRole('button', { name: 'Restore memory.md' })).toBeNull();
  });
});
