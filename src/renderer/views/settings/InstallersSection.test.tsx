// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Installers: how the Installers tab of the Commands palette
// installs, the prompt it uses, the files of the user's own entries and the way
// back to the app's. The main process is a fake one, as installers/ipc.ts is.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE } from '../../../common/installers/prompt';
import type { InstallerSettings } from '../../../common/installers/prompt';
import type { InstallersState } from '../../../common/installers/state';
import { InstallersSection } from './InstallersSection';

let state: InstallersState;
let listeners: Set<(state: InstallersState) => void>;
const tell = (changes: Partial<InstallersState>): void => {
  state = { ...state, ...changes };
  for (const listener of listeners) listener(state);
};
const api = {
  getInstallers: vi.fn(() => Promise.resolve(state)),
  setInstallerSettings: vi.fn((changes: Partial<InstallerSettings>): Promise<{ ok: boolean; error?: string }> => {
    tell({ settings: { ...state.settings, ...changes } });
    return Promise.resolve({ ok: true });
  }),
  restoreDefaultInstallers: vi.fn(() => {
    tell({ changedDefaults: 0 });
    return Promise.resolve({ ok: true });
  }),
  importInstallers: vi.fn((): Promise<object> => Promise.resolve({ ok: true, added: 2, duplicates: 1, invalid: 0 })),
  exportInstallers: vi.fn((): Promise<object> => Promise.resolve({ ok: true, count: 1 })),
  onInstallersChanged: (listener: (state: InstallersState) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

beforeEach(() => {
  state = {
    installers: [
      { id: 'd1', origin: 'default', url: 'https://a.dev/1', description: 'One.', category: 'Design' },
      { id: 'm1', origin: 'own', url: 'https://a.dev/2', description: 'Two.', category: 'Design' },
    ],
    runs: {},
    settings: { ...DEFAULT_SETTINGS },
    changedDefaults: 2,
    clis: ['claude', 'codex'],
  };
  listeners = new Set();
  vi.clearAllMocks();
  vi.stubGlobal('api', api);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function open(): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  render(<InstallersSection />);
  await waitFor(() => {
    expect(screen.getByRole('switch', { name: 'Ask before running' })).toBeEnabled();
  });
  return user;
}
const select = (name: string) => screen.getByRole<HTMLSelectElement>('combobox', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });

test('the settings as they are, each saved as it changes', async () => {
  const user = await open();
  const ask = screen.getByRole('switch', { name: 'Ask before running' });
  expect(ask).toBeChecked();
  await user.click(ask);
  expect(api.setInstallerSettings).toHaveBeenLastCalledWith({ confirm: false });
  expect(ask).not.toBeChecked();
  expect(select('Where to install')).toHaveValue('recommended');
  await user.selectOptions(select('Where to install'), 'For me, in every project');
  expect(api.setInstallerSettings).toHaveBeenLastCalledWith({ scope: 'user' });
  await user.selectOptions(select('CLI for installs in the background'), 'Codex');
  expect(api.setInstallerSettings).toHaveBeenLastCalledWith({ engine: 'codex' });
  expect(select('CLI for installs in the background')).toHaveValue('codex');
});

test('only the CLIs that are on can be chosen, and the one chosen before', async () => {
  state.settings.engine = 'opencode';
  await open();
  expect([...select('CLI for installs in the background').options].map((option) => option.text)).toEqual(["The session's CLI", 'Claude Code', 'Codex', 'OpenCode']);
  act(() => {
    tell({ settings: DEFAULT_SETTINGS });
  });
  expect(select('CLI for installs in the background').options).toHaveLength(3);
});

test('the time limit is saved when it is written, and goes back when it is wrong', async () => {
  const user = await open();
  const limit = screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Time limit' });
  await user.clear(limit);
  await user.type(limit, '30');
  expect(api.setInstallerSettings).not.toHaveBeenCalled();
  await user.tab();
  expect(api.setInstallerSettings).toHaveBeenLastCalledWith({ timeoutMin: 30 });
  api.setInstallerSettings.mockResolvedValueOnce({ ok: false, error: 'From 2 to 60.' });
  await user.clear(limit);
  await user.type(limit, '99');
  await user.tab();
  expect(screen.getByRole('alert')).toHaveTextContent('From 2 to 60.');
  expect(limit).toHaveValue(30);
  await user.click(limit);
  await user.tab();
  expect(api.setInstallerSettings).toHaveBeenCalledTimes(2);
});

test('before they are read nothing can be changed, and a page that is left hears nothing more', async () => {
  let answer: (state: InstallersState) => void = () => {};
  api.getInstallers.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const page = render(<InstallersSection />);
  expect(screen.getByRole('switch', { name: 'Ask before running' })).toBeDisabled();
  expect(button('Edit install prompt…')).toBeDisabled();
  page.unmount();
  await act(async () => {
    answer(state);
    await Promise.resolve();
  });
  expect(listeners.size).toBe(0);
});

test('settings that cannot be read say so', async () => {
  api.getInstallers.mockRejectedValueOnce(new Error('no database'));
  render(<InstallersSection />);
  expect(await screen.findByRole('alert')).toHaveTextContent('no database');
});

test('the install prompt is written in a window of its own, with what its placeholders stand for', async () => {
  const user = await open();
  expect(screen.queryByRole('button', { name: 'Reset to default' })).toBeNull();
  await user.click(button('Edit install prompt…'));
  const dialog = within(screen.getByRole('dialog', { name: 'Install prompt' }));
  const area = dialog.getByRole<HTMLTextAreaElement>('textbox');
  expect(area).toHaveValue(DEFAULT_TEMPLATE);
  expect(area).toHaveFocus();
  expect(dialog.getByText('{{scope}}')).toBeInTheDocument();
  fireEvent.change(area, { target: { value: 'Install {{url}}' } });
  await user.click(dialog.getByRole('button', { name: 'Save' }));
  expect(api.setInstallerSettings).toHaveBeenLastCalledWith({ template: 'Install {{url}}' });
  expect(screen.queryByRole('dialog')).toBeNull();
  await user.click(button('Reset to default'));
  expect(api.setInstallerSettings).toHaveBeenLastCalledWith({ template: null });
});

test('a prompt that cannot be saved stays in its window with the reason', async () => {
  const user = await open();
  await user.click(button('Edit install prompt…'));
  api.setInstallerSettings.mockResolvedValueOnce({ ok: false, error: 'It needs {{url}}.' });
  await user.click(button('Save'));
  expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('It needs {{url}}.');
  await user.click(button('Cancel'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test("the user's own entries go to a file, and come from one", async () => {
  const user = await open();
  const said = () => screen.getByRole('status').textContent;
  expect(screen.getByText(/You have 1 of your own/)).toBeInTheDocument();
  await user.click(button('Export…'));
  expect(said()).toBe('1 exported.');
  await user.click(button('Import…'));
  expect(said()).toBe('2 added, 1 already in the list.');
  api.importInstallers.mockResolvedValueOnce({ ok: true, added: 0, duplicates: 0, invalid: 3 });
  await user.click(button('Import…'));
  expect(said()).toBe('0 added, 3 not valid.');
  api.importInstallers.mockResolvedValueOnce({ canceled: true });
  await user.click(button('Import…'));
  expect(said()).toBe('');
  api.importInstallers.mockResolvedValueOnce({ ok: false, error: 'This file is not a list of installers.' });
  await user.click(button('Import…'));
  expect(screen.getByRole('alert')).toHaveTextContent('not a list');
});

test('an export that is given up, or cannot be written', async () => {
  const user = await open();
  api.exportInstallers.mockResolvedValueOnce({ canceled: true });
  await user.click(button('Export…'));
  expect(screen.getByRole('status')).toHaveTextContent(/^$/);
  api.exportInstallers.mockResolvedValueOnce({ ok: false, error: 'The disk is full.' });
  await user.click(button('Export…'));
  expect(screen.getByRole('alert')).toHaveTextContent('The disk is full.');
});

test('without entries of your own there is nothing to export', async () => {
  state.installers = [];
  await open();
  expect(button('Export…')).toBeDisabled();
  expect(button('Import…')).toBeEnabled();
});

test("the app's entries come back after a question", async () => {
  const confirm = vi.fn(() => false);
  vi.stubGlobal('confirm', confirm);
  const user = await open();
  expect(screen.getByText(/You changed or deleted 2 of them/)).toBeInTheDocument();
  await user.click(button('Restore defaults'));
  expect(api.restoreDefaultInstallers).not.toHaveBeenCalled();
  confirm.mockReturnValue(true);
  await user.click(button('Restore defaults'));
  expect(api.restoreDefaultInstallers).toHaveBeenCalled();
  expect(button('Restore defaults')).toBeDisabled();
  expect(screen.getByText(/They are all there as the app brings them/)).toBeInTheDocument();
});
