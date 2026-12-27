// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Data group of a project's settings and the dialog that deletes what is old, with the words they share with the phone.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { deletedText, oldPartText, projectSpaceText } from '../../../../shared/src/maintenance-text';
import type { OldData } from '../../../../shared/src/maintenance-types';
import { dayMonthsAgo, dayText, newestDay } from '../../../../shared/src/old-data';

const showHistoryDialog = vi.hoisted(() => vi.fn());
vi.mock('../activity/HistoryDialog', () => ({ showHistoryDialog }));

import { ProjectDataGroup } from './ProjectDataGroup';
import { instance } from '../../../../testing/must';

const MB = 1024 * 1024;
const NOTHING: OldData = { actions: 0, sessions: 0, reviews: 0, jobs: 0, phases: 0, todos: 0 };
const OLD: OldData = { actions: 12430, sessions: 85, reviews: 1, jobs: 0, phases: 3, todos: 10 };
const getProjectData = vi.fn();
const deleteOldProjectData = vi.fn();
const compactDatabase = vi.fn();
const onDatabaseChanged = vi.fn();
const setApi = (api: unknown): void => {
  Object.assign(window, { api: api });
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 12) });
  for (const mock of [getProjectData, deleteOldProjectData, compactDatabase, onDatabaseChanged, showHistoryDialog]) mock.mockReset();
  getProjectData.mockImplementation((_id: string, day?: string) => Promise.resolve({ bytes: 34 * MB, old: day === undefined ? null : OLD }));
  onDatabaseChanged.mockReturnValue(() => undefined);
  setApi({ getProjectData, deleteOldProjectData, compactDatabase, onDatabaseChanged });
});
afterEach(() => {
  // A dialog is a page of its own: left open, it would hear the keys of the next test.
  act(() => {
    for (const close of document.querySelectorAll<HTMLButtonElement>('[role=dialog] .new-session-cancel-btn')) close.click();
  });
  cleanup();
  vi.useRealTimers();
  document.body.replaceChildren();
  setApi(undefined);
});

const settle = (): Promise<void> =>
  act(async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
  });
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });
const boxes = (): string[] =>
  screen.getAllByRole('checkbox').map((box) => {
    const { checked, disabled } = instance(box, HTMLInputElement);
    return `${box.closest('label')?.querySelector('b')?.textContent} ${checked ? 'on' : 'off'}${disabled ? ' (disabled)' : ''}`;
  });
const press = async (name: string): Promise<void> => {
  fireEvent.click(button(name));
  await settle();
};
async function openDialog(): Promise<void> {
  render(<ProjectDataGroup projectId="p1" />);
  await settle();
  await press('Delete old data…');
}

describe('the words', () => {
  test('what a part has, and what was deleted', () => {
    expect(oldPartText('activity', OLD)).toBe('12,430 actions in 85 sessions, 1 review');
    expect(oldPartText('activity', { ...NOTHING, reviews: 2 })).toBe('2 reviews');
    expect(oldPartText('factory', { ...NOTHING, jobs: 1 })).toBe('1 job');
    expect(oldPartText('plan', OLD)).toBe('3 phases, 10 todos');
    expect(oldPartText('factory', OLD)).toBe('');
    expect(deletedText(OLD)).toBe('Deleted 12,430 actions in 85 sessions, 1 review, 3 phases, 10 todos.');
    expect(deletedText(NOTHING)).toBe('There was nothing to delete.');
  });

  test('the days: some months ago, the last day of a shorter month, and a week ago at the latest', () => {
    expect(dayText(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(dayMonthsAgo(3, new Date(2026, 11, 21))).toBe('2026-09-21');
    expect(dayMonthsAgo(1, new Date(2026, 2, 31))).toBe('2026-02-28');
    expect(dayMonthsAgo(12, new Date(2026, 1, 28))).toBe('2025-02-28');
    expect(dayMonthsAgo(3, new Date(2026, 0, 31))).toBe('2025-10-31');
    expect(newestDay(new Date(2026, 0, 3))).toBe('2025-12-27');
  });
});

describe('the group', () => {
  test('it says about how much the project takes, again when the database changes', async () => {
    render(<ProjectDataGroup projectId="p1" />);
    const said = (): string => document.getElementById('ws-set-data-space')?.textContent ?? '';
    expect(said()).toBe('Reading…');
    await settle();
    expect(said()).toBe(projectSpaceText(34 * MB));
    expect(said()).toMatch(/^About 34 MB of the database/);
    getProjectData.mockResolvedValue({ error: 'There is no such project.' });
    act(() => {
      (onDatabaseChanged.mock.lastCall?.[0] as () => void)();
    });
    await settle();
    expect(said()).toBe('There is no such project.');
  });

  test('without the call it says so, and an answer that comes late changes nothing', async () => {
    render(<ProjectDataGroup projectId="p1" />).unmount();
    await settle();
    setApi(undefined);
    render(<ProjectDataGroup projectId="p1" />);
    await settle();
    expect(document.getElementById('ws-set-data-space')?.textContent).toBe('The data of a project cannot be read here.');
  });
});

describe('the dialog', () => {
  test('it counts what is older than three months, and deletes the parts that are ticked and have something', async () => {
    await openDialog();
    expect(getProjectData).toHaveBeenLastCalledWith('p1', '2026-09-21');
    expect(boxes()).toEqual(['Activity: 12,430 actions in 85 sessions, 1 review on', 'Software factory: nothing that old off (disabled)', 'Plan archive: 3 phases, 10 todos on']);
    const plan = screen.getByRole('checkbox', { name: /Plan archive/ });
    fireEvent.click(plan);
    fireEvent.click(plan);
    expect(boxes()[2]).toBe('Plan archive: 3 phases, 10 todos on');
    fireEvent.click(plan);
    deleteOldProjectData.mockResolvedValue({ deleted: { ...OLD, phases: 0, todos: 0 }, canCompact: false });
    await press('Delete');
    expect(deleteOldProjectData).toHaveBeenCalledWith('p1', '2026-09-21', ['activity']);
    expect(screen.getByRole('status').textContent).toBe('Deleted 12,430 actions in 85 sessions, 1 review. ');
    expect(screen.queryByRole('button', { name: 'Compact the database' })).toBeNull();
    await press('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test("another age, or a day of the user's, is counted again; nothing can be deleted meanwhile", async () => {
    await openDialog();
    const day = screen.getByLabelText<HTMLInputElement>('Before');
    expect([day.value, day.disabled, day.max]).toEqual(['2026-09-21', true, '2026-12-14']);
    let answer: (value: unknown) => void = vi.fn();
    getProjectData.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '12' } });
    expect(getProjectData).toHaveBeenLastCalledWith('p1', '2025-12-21');
    expect(boxes()[0]).toBe('Activity: counting… on');
    expect(button('Delete').disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'day' } });
    await settle();
    expect([day.value, day.disabled]).toEqual(['2026-09-21', false]);
    fireEvent.change(day, { target: { value: '2026-10-01' } });
    answer({ bytes: 0, old: NOTHING });
    await settle();
    expect(getProjectData).toHaveBeenLastCalledWith('p1', '2026-10-01');
    expect(button('Delete').disabled).toBe(false);
    getProjectData.mockResolvedValue({ bytes: 0, old: NOTHING });
    fireEvent.change(day, { target: { value: '2026-10-02' } });
    await settle();
    expect(button('Delete').disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(deleteOldProjectData).not.toHaveBeenCalled();
  });

  test('a day that cannot be chosen, and a deletion that failed, say why; it can be tried again', async () => {
    getProjectData.mockImplementation((_id: string, day?: string) => Promise.resolve(day === undefined ? { bytes: 0, old: null } : { error: 'Choose a day, such as 2026-01-31.' }));
    await openDialog();
    expect(screen.getByRole('alert').textContent).toBe('Choose a day, such as 2026-01-31.');
    getProjectData.mockResolvedValue({ bytes: 0, old: OLD });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '6' } });
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    deleteOldProjectData.mockRejectedValueOnce(new Error('database is locked'));
    await press('Delete');
    expect(screen.getByRole('alert').textContent).toBe('database is locked');
    expect(button('Delete').disabled).toBe(false);
  });

  test('when much of the file is empty now it can be compacted from there', async () => {
    await openDialog();
    deleteOldProjectData.mockResolvedValue({ deleted: OLD, canCompact: true });
    await press('Delete');
    compactDatabase.mockResolvedValueOnce({ before: 440 * MB, after: 200 * MB });
    await press('Compact the database');
    expect(screen.getByRole('status').textContent).toMatch(/It took 440 MB, now 200 MB\.$/);
    expect(screen.queryByRole('button', { name: 'Compact the database' })).toBeNull();
    await press('Close');
    await press('Delete old data…');
    await press('Delete');
    compactDatabase.mockResolvedValueOnce({ error: 'The disk is full.' });
    await press('Compact the database');
    expect(screen.getByRole('status').textContent).toMatch(/The database was not compacted\. The disk is full\.$/);
  });

  test('the history can be downloaded first, and Cancel deletes nothing', async () => {
    await openDialog();
    await press('Download the history first…');
    expect(showHistoryDialog).toHaveBeenCalledWith('p1');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    await press('Delete old data…');
    await press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(deleteOldProjectData).not.toHaveBeenCalled();
  });
});
