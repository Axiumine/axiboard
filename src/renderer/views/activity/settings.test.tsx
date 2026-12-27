// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity group of the project's settings, and the dialog that downloads the history.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ALL_ON, changeListeners, deferred, installApi, sinceArg } from './activity.scenarios';

const confirm = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('../../ui/form-dialog', () => ({ confirmDestructive: confirm.ask }));

import { INDEX_OFF_WARNING, NEEDS_INDEX, ActivitySettingsGroup } from './ActivitySettingsGroup';
import { showHistoryDialog } from './HistoryDialog';
import type { ActivityApi } from '../../../common/ipc/activity-api';

let restore: () => void = () => undefined;
const changes = changeListeners();
const getActivitySettings = vi.fn();
const saveActivitySetting = vi.fn();
const downloadHistory = vi.fn<ActivityApi['downloadHistory']>();
const revealFile = vi.fn();

beforeEach(() => {
  confirm.ask.mockReset().mockResolvedValue(true);
  getActivitySettings.mockReset().mockResolvedValue(ALL_ON);
  saveActivitySetting.mockReset().mockImplementation((_id: string, use: string, on: boolean) => Promise.resolve({ ...ALL_ON, [use]: on }));
  downloadHistory.mockReset().mockResolvedValue({ saved: '/home/user/history.md' });
  revealFile.mockReset().mockResolvedValue({});
  restore = installApi({ getActivitySettings, saveActivitySetting, downloadHistory, revealFile, onActivityChanged: changes.api });
});
afterEach(() => {
  restore();
  document.body.replaceChildren();
});

const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
const switchOf = (label: string): HTMLInputElement => screen.getByRole('checkbox', { name: label });

describe('ActivitySettingsGroup', () => {
  test('four switches, as the settings are, saved at once', async () => {
    render(<ActivitySettingsGroup projectId="p1" />);
    expect(switchOf('Index of the actions')).toBeDisabled();
    await waitFor(() => expect(switchOf('Index of the actions')).toBeChecked());
    for (const label of ['Index of the actions', 'Tokens and cost', 'Activity tab', 'Review of the harness']) {
      expect(switchOf(label)).toBeChecked();
      expect(switchOf(label)).toBeEnabled();
    }
    fireEvent.click(switchOf('Tokens and cost'));
    await waitFor(() => expect(saveActivitySetting).toHaveBeenCalledWith('p1', 'cost', false));
    await waitFor(() => expect(switchOf('Tokens and cost')).not.toBeChecked());
    expect(confirm.ask).not.toHaveBeenCalled();
    fireEvent.click(switchOf('Tokens and cost'));
    await waitFor(() => expect(saveActivitySetting).toHaveBeenLastCalledWith('p1', 'cost', true));
  });

  test('turning the index off asks first, and does nothing if the user says no', async () => {
    confirm.ask.mockResolvedValueOnce(false);
    render(<ActivitySettingsGroup projectId="p1" />);
    await waitFor(() => expect(switchOf('Index of the actions')).toBeChecked());
    fireEvent.click(switchOf('Index of the actions'));
    await flush();
    expect(confirm.ask).toHaveBeenCalledWith(INDEX_OFF_WARNING);
    expect(saveActivitySetting).not.toHaveBeenCalled();
    expect(switchOf('Index of the actions')).toBeChecked();
    fireEvent.click(switchOf('Index of the actions'));
    await waitFor(() => expect(saveActivitySetting).toHaveBeenCalledWith('p1', 'index', false));
  });

  test('turning the index on needs no question', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    render(<ActivitySettingsGroup projectId="p1" />);
    await waitFor(() => expect(switchOf('Index of the actions')).not.toBeChecked());
    fireEvent.click(switchOf('Index of the actions'));
    await waitFor(() => expect(saveActivitySetting).toHaveBeenCalledWith('p1', 'index', true));
    expect(confirm.ask).not.toHaveBeenCalled();
  });

  test('with the index off the other five are disabled and say why', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    render(<ActivitySettingsGroup projectId="p1" />);
    await waitFor(() => expect(switchOf('Tokens and cost')).toBeDisabled());
    expect(switchOf('Index of the actions')).toBeEnabled();
    expect(switchOf('Tool output size')).toBeDisabled();
    expect(switchOf('Activity tab')).toBeDisabled();
    expect(switchOf('Review of the harness')).toBeDisabled();
    expect(switchOf('Project memory updates')).toBeDisabled();
    expect(screen.getAllByText(NEEDS_INDEX)).toHaveLength(5);
  });

  test('the memory updates are off until turned on', async () => {
    render(<ActivitySettingsGroup projectId="p1" />);
    await waitFor(() => expect(switchOf('Project memory updates')).toBeEnabled());
    expect(switchOf('Project memory updates')).not.toBeChecked();
    fireEvent.click(switchOf('Project memory updates'));
    await waitFor(() => expect(saveActivitySetting).toHaveBeenCalledWith('p1', 'memory', true));
  });

  test('a save that failed says why', async () => {
    saveActivitySetting.mockResolvedValueOnce({ error: 'Could not save.' });
    render(<ActivitySettingsGroup projectId="p1" />);
    await waitFor(() => expect(switchOf('Activity tab')).toBeChecked());
    fireEvent.click(switchOf('Activity tab'));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not save.');
    fireEvent.click(switchOf('Activity tab'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  test('the download of the history opens its dialog, with the index off as well', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    render(<ActivitySettingsGroup projectId="p1" />);
    await waitFor(() => expect(switchOf('Tokens and cost')).toBeDisabled());
    const button = screen.getByRole('button', { name: 'Download the history…' });
    expect(button).toBeEnabled();
    fireEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Download the history' })).toBeInTheDocument();
  });
});

describe('the history dialog', () => {
  const dialog = async (): Promise<HTMLElement> => {
    await act(() => {
      showHistoryDialog('p1');
      return Promise.resolve();
    });
    const found = await screen.findByRole('dialog', { name: 'Download the history' });
    await flush();
    return found;
  };
  const box = (name: string): HTMLInputElement => screen.getByRole('checkbox', { name: (label) => label.startsWith(name) });

  test('every section is ticked, with its hint; a section whose use is off is unticked, disabled, with the reason', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, review: false });
    const el = await dialog();
    expect(within(el).getAllByRole('checkbox')).toHaveLength(9);
    expect(box('PRD')).toBeChecked();
    expect(within(el).getByText(/Product requirements/)).toBeInTheDocument();
    await waitFor(() => expect(box('Signals')).toBeDisabled());
    expect(box('Signals')).not.toBeChecked();
    expect(box('Reviews of the harness')).toBeDisabled();
    expect(within(el).getAllByText('Needs "Review of the harness", which is off.')).toHaveLength(2);
    expect(box('Summary')).toBeEnabled();
  });

  test('without the index only the PRD and the legend can be had', async () => {
    getActivitySettings.mockResolvedValue({ ...ALL_ON, index: false });
    await dialog();
    await waitFor(() => expect(box('Summary')).toBeDisabled());
    expect(box('PRD')).toBeEnabled();
    expect(box('Legend')).toBeEnabled();
    expect(screen.getAllByText('Needs the index of the actions, which is off.')).toHaveLength(7);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(downloadHistory).toHaveBeenCalledWith('p1', { sections: ['prd', 'legend'] }));
  });

  test('select all and none; nothing ticked cannot be downloaded', async () => {
    await dialog();
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    expect(box('PRD')).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    fireEvent.click(box('Legend'));
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
    fireEvent.click(box('Legend'));
    expect(box('Legend')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(box('Whole timeline')).toBeChecked();
    fireEvent.click(box('Whole timeline'));
    expect(box('Whole timeline')).not.toBeChecked();
  });

  test('the period: everything by default, the last days, or two days, the end of the last one included', async () => {
    await dialog();
    expect(screen.getByRole('radio', { name: 'Everything' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Last 7 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(downloadHistory).toHaveBeenCalledTimes(1));
    expect(sinceArg(downloadHistory.mock.calls[0])).toMatch(/^\d{4}-/);
  });

  test('from … to: the dates are asked as the local day, and the wrong way round cannot be downloaded', async () => {
    await dialog();
    expect(screen.queryByLabelText('From')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /^From/ }));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-01' } });
    expect(screen.getByText('The first day is after the last.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-12' } });
    expect(screen.queryByText('The first day is after the last.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(downloadHistory).toHaveBeenCalledTimes(1));
    expect(downloadHistory.mock.calls[0]?.[1]).toMatchObject({ since: new Date(2026, 11, 10).toISOString(), until: new Date(2026, 11, 13).toISOString() });
  });

  test('while it runs the form is held; on success it says where the file is and shows it in the folder', async () => {
    const pending = deferred<Awaited<ReturnType<ActivityApi['downloadHistory']>>>();
    downloadHistory.mockImplementationOnce(() => pending.promise);
    const el = await dialog();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Writing the history/);
    expect(el.querySelector('fieldset.ac-history')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download' })).toBeDisabled();
    await act(async () => {
      pending.resolve({ saved: '/home/user/history.md' });
      await Promise.resolve();
    });
    expect(await screen.findByText('/home/user/history.md')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show in the folder' }));
    expect(revealFile).toHaveBeenCalledWith('/home/user/history.md');
    revealFile.mockRejectedValueOnce(new Error('It was moved.'));
    fireEvent.click(screen.getByRole('button', { name: 'Show in the folder' }));
    expect((await screen.findByRole('alert')).textContent).toBe('It was moved.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('a canceled save goes back to the form, a failure is shown and the form stays', async () => {
    downloadHistory.mockResolvedValueOnce({ canceled: true }).mockResolvedValueOnce({ error: 'The disk is full.' }).mockRejectedValueOnce(new Error('Lost.'));
    await dialog();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(downloadHistory).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled());
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The disk is full.');
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Lost.'));
  });

  test('where there is no activity the download says so; Escape and Cancel close the dialog', async () => {
    restore();
    restore = installApi({ getActivitySettings });
    await dialog();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not available/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await dialog();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('Ctrl+Enter downloads, but only when it can', async () => {
    await dialog();
    fireEvent.click(screen.getByRole('button', { name: 'Select none' }));
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    await flush();
    expect(downloadHistory).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(downloadHistory).toHaveBeenCalledTimes(1));
  });
});
