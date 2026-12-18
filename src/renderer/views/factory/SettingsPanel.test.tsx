// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { defaultFolderSettings } from '../../../common/factory/settings';
import type { FactorySettings } from '../../../common/factory/types';
import { installApi, restoreApi, settingsOf } from './panels.scenarios';
import { SettingsPanel } from './SettingsPanel';

const A = '/work/app';
const B = '/work/lib';

afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function setup(settings: FactorySettings = settingsOf(), folders = [A, B], calls: Parameters<typeof installApi>[0] = {}) {
  const api = installApi({
    saveFactorySettings: vi.fn((_id: string, patch: Partial<FactorySettings>) => Promise.resolve({ ok: true, settings: { ...settings, ...patch } })),
    factoryAction: vi.fn().mockResolvedValue({ ok: true }),
    ...calls,
  });
  const view = render(<SettingsPanel projectId="p1" projectName="Demo" settings={settings} folders={folders} />);
  return { api, view };
}

const save = (): void => { fireEvent.click(screen.getByText('Save')); };

describe('the fields', () => {
  test('show the settings, a block for each folder', () => {
    setup(settingsOf({ defaultFolder: B, issueLabel: 'ship', trustedBots: ['sentry'], hours: { from: 8, to: 17 } }));
    expect(screen.getByLabelText<HTMLSelectElement>('Default folder').value).toBe(B);
    expect(screen.getByLabelText<HTMLInputElement>('Issue label').value).toBe('ship');
    expect(screen.getByLabelText<HTMLInputElement>('Trusted bots').value).toBe('sentry');
    expect(screen.getByLabelText<HTMLInputElement>('From hour').value).toBe('8');
    expect(screen.getAllByLabelText('Check command')).toHaveLength(2);
    expect(screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent)).toEqual([A, B]);
    expect(screen.getAllByText('First folder')[0]?.hasAttribute('disabled')).toBe(true);
  });

  test('without a default folder the first-folder option can be chosen', () => {
    setup();
    expect(screen.getByLabelText<HTMLSelectElement>('Default folder').value).toBe('');
    expect(screen.getByText('First folder').hasAttribute('disabled')).toBe(false);
    expect(screen.queryByLabelText('From hour')).toBeNull();
  });
});

describe('Save', () => {
  test('sends only what changed and says Saved', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Issue label'), { target: { value: 'ship' } });
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Max rounds'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Daily jobs'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText('Quota pause percent'), { target: { value: '60' } });
    fireEvent.click(screen.getByLabelText('Run when the quota cannot be read'));
    save();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { issueLabel: 'ship', concurrency: 2, maxRounds: 4, dailyJobs: 7, quotaPausePercent: 60, runWithoutQuota: true });
  });

  test('the models, budgets, hours and a folder', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Model for spec'), { target: { value: 'fable' } });
    fireEvent.change(screen.getByLabelText('Judge budget'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Build budget'), { target: { value: '20' } });
    fireEvent.click(screen.getByLabelText('Any time'));
    fireEvent.change(screen.getByLabelText('From hour'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('To hour'), { target: { value: '19' } });
    fireEvent.change(screen.getAllByLabelText('Check command').pop() as HTMLElement, { target: { value: 'make' } });
    fireEvent.change(screen.getByLabelText('Default folder'), { target: { value: A } });
    fireEvent.change(screen.getByLabelText('Trusted bots'), { target: { value: 'sentry, renovate' } });
    save();
    await screen.findByText('Saved');
    const patch = api.saveFactorySettings.mock.calls[0]?.[1] as Partial<FactorySettings>;
    expect(patch).toMatchObject({
      models: { intake: 'opus', spec: 'fable', build: 'opus', approve: 'opus' },
      budgets: { judgeUsd: 3, buildUsd: 20 },
      hours: { from: 8, to: 19 },
      defaultFolder: A,
      trustedBots: ['sentry', 'renovate'],
      folders: { [B]: { ...defaultFolderSettings(), checkCommand: 'make' } },
    });
    expect(Object.keys(patch.folders ?? {})).toEqual([B]);
  });

  test('a second Save sends only what changed since the first', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Issue label'), { target: { value: 'ship' } });
    save();
    await screen.findByText('Saved');
    fireEvent.change(screen.getByLabelText('Max rounds'), { target: { value: '2' } });
    expect(screen.queryByText('Saved')).toBeNull();
    save();
    await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalledTimes(2));
    expect(api.saveFactorySettings).toHaveBeenLastCalledWith('p1', { maxRounds: 2 });
  });

  test('a refusal shows its error and no Saved', async () => {
    setup(settingsOf(), [A], { saveFactorySettings: vi.fn().mockResolvedValue({ error: 'Disk full.' }) });
    save();
    expect(await screen.findByText('Disk full.')).toBeInTheDocument();
    expect(screen.queryByText('Saved')).toBeNull();
  });

  test('a folder that appears after the form was made starts from the settings', async () => {
    const { api, view } = setup(settingsOf(), [A]);
    view.rerender(<SettingsPanel projectId="p1" projectName="Demo" settings={settingsOf()} folders={[A, B]} />);
    expect(screen.getAllByLabelText('Check command')).toHaveLength(2);
    fireEvent.change(screen.getAllByLabelText('Check command').pop() as HTMLElement, { target: { value: 'make' } });
    save();
    await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalled());
    const patch = api.saveFactorySettings.mock.calls[0]?.[1] as Partial<FactorySettings>;
    expect(patch.folders?.[B]?.checkCommand).toBe('make');
  });
});

describe('the consents and the off switch', () => {
  test('Allow merging alone... and Work without branch protection... open their dialogs', () => {
    setup();
    fireEvent.click(screen.getByText('Allow merging alone...'));
    expect(screen.getByRole('dialog', { name: 'Allow merging alone — Demo' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByText('Work without branch protection...'));
    expect(screen.getByRole('dialog', { name: 'Work without branch protection — Demo' })).toBeInTheDocument();
  });

  test('Turn the factory off asks, then saves enabled false', async () => {
    const { api } = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByText('Turn the factory off'));
    expect(confirm).toHaveBeenCalledWith('Turn the factory off for this project?');
    expect(api.saveFactorySettings).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText('Turn the factory off'));
    await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { enabled: false }));
  });

  test('a refused switch-off shows its error', async () => {
    setup(settingsOf(), [A], { saveFactorySettings: vi.fn().mockResolvedValue({ error: 'Busy.' }) });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByText('Turn the factory off'));
    expect(await screen.findByText('Busy.')).toBeInTheDocument();
  });
});
