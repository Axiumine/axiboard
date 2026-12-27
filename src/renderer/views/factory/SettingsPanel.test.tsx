// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { defaultFolderSettings, normalizeFactorySettings } from '../../../common/factory/settings';
import type { FactorySettings } from '../../../common/factory/types';
import { PHASE_HELP } from '../../../../shared/src/factory-labels';
import { installApi, restoreApi, settingsOf, storedSettingsOf } from './panels.scenarios';
import { SettingsPanel } from './SettingsPanel';
import { must, callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';
import { fieldsOf } from '../../../common/unknown-values';

const A = '/work/app';
const B = '/work/lib';

afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function setup(settings: FactorySettings = settingsOf(), folders = [A, B], calls: Parameters<typeof installApi>[0] = {}, extra: Partial<React.ComponentProps<typeof SettingsPanel>> = {}) {
  const api = installApi({
    saveFactorySettings: vi.fn((_id: string, patch: Partial<FactorySettings>) => Promise.resolve({ ok: true, settings: { ...settings, ...patch } })),
    factoryAction: vi.fn().mockResolvedValue({ ok: true }),
    ...calls,
  });
  const view = render(<SettingsPanel projectId="p1" projectName="Demo" settings={settings} folders={folders} {...extra} />);
  return { api, view };
}

const save = (): void => {
  fireEvent.click(screen.getByText('Save'));
};

describe('the fields', () => {
  test('show the settings, a block for each folder', () => {
    setup(settingsOf({ defaultFolder: B, issueLabel: 'ship', trustedBots: ['sentry'], hours: { from: 8, to: 17 } }));
    expect(screen.getByLabelText<HTMLSelectElement>('Default folder').value).toBe(B);
    expect(screen.getByLabelText<HTMLInputElement>('Issue label').value).toBe('ship');
    expect(screen.getByLabelText<HTMLInputElement>('Trusted bots').value).toBe('sentry');
    expect(screen.getByLabelText<HTMLInputElement>('From hour').value).toBe('8');
    expect(screen.getAllByLabelText('Check command')).toHaveLength(2);
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([A, B]);
    expect(screen.getByText('Automatic').hasAttribute('disabled')).toBe(false);
  });

  test('every number box tells its limits in its title, and the hints of the ones with no limit in theirs say them', () => {
    setup();
    const title = (label: string): string | null => screen.getByLabelText(label).getAttribute('title');
    expect(title('Concurrency')).toBe('1 to 8, whole numbers');
    expect(title('Highest concurrency')).toBe('1 to 32, whole numbers');
    expect(title('Highest load per CPU')).toBe('0.1 to 4');
    expect(title('Lowest free memory in MB')).toBe('0 to 1048576, whole numbers');
    expect(title('Max rounds')).toBe('1 to 5, whole numbers');
    expect(title('Daily jobs')).toBe('1 to 50, whole numbers');
    expect(title('Quota pause percent')).toBe('10 to 100, whole numbers');
    expect(title('Judge budget')).toBe('More than 0, up to 20 dollars');
    expect(title('Build budget')).toBe('More than 0, up to 100 dollars');
    expect(screen.getByText(/Jobs the factory starts in a day/)).toHaveTextContent('(1-50)');
    expect(screen.getByText(/Pause when the 5-hour window/)).toHaveTextContent('percent, 10-100');
    expect(screen.getByText(/A new stage starts beside running ones/)).toHaveTextContent('(0.1-4)');
    expect(screen.getByText(/The most a run of a stage may cost/)).toHaveTextContent('more than 0; up to 20 for a judge and 100 for a build');
  });

  test('the hours say that they are whole hours of the day, and a box of them tells its limits', () => {
    setup(settingsOf({ hours: { from: 8, to: 17 } }));
    expect(screen.getByText(/The hours the autopilot may start work/)).toHaveTextContent('Whole hours, 0-23');
    expect(screen.getByLabelText('From hour')).toHaveAttribute('title', '0 to 23, whole numbers');
  });

  test('the budgets say where they hold and that Codex has no dollar cap per run, its cost being not measured', () => {
    setup();
    const hint = screen.getByText(/The most a run of a stage may cost/);
    expect(hint).toHaveTextContent(/Codex has no dollar cap per run/);
    expect(hint).toHaveTextContent(/not measured/);
    expect(hint).not.toHaveTextContent(/OpenCode/);
  });

  test('without a default folder the automatic one is chosen, and names the folder the engine found', () => {
    setup(settingsOf(), [A, B], {}, { defaultFolder: A });
    expect(screen.getByLabelText<HTMLSelectElement>('Default folder').value).toBe('');
    expect(screen.getByText(`Automatic: ${A}`)).toBeInTheDocument();
    expect(screen.queryByLabelText('From hour')).toBeNull();
  });

  test('the automatic folder is not named when the engine found none, or when the user set one', () => {
    setup(settingsOf(), [A, B]);
    expect(screen.getByText('Automatic')).toBeInTheDocument();
    cleanup();
    setup(settingsOf({ defaultFolder: B }), [A, B], {}, { defaultFolder: B });
    expect(screen.getByText('Automatic')).toBeInTheDocument();
    expect(screen.queryByText(`Automatic: ${B}`)).toBeNull();
  });

  test('choosing automatic again clears the folder that was set', async () => {
    const { api } = setup(settingsOf({ defaultFolder: B }), [A, B]);
    fireEvent.change(screen.getByLabelText('Default folder'), { target: { value: '' } });
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { defaultFolder: '' });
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

  test('a blank number, label or hour is not saved: Saved is followed by what was left as it was', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Daily jobs'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Max rounds'), { target: { value: '  ' } });
    fireEvent.change(screen.getByLabelText('Issue label'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Highest load per CPU'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Judge budget'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '2' } });
    save();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByText('Left as they were, because they were blank: Issue label, Highest load per CPU, Max rounds, Daily jobs, Judge budget.')).toBeInTheDocument();
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', expect.objectContaining({ concurrency: 2 }));
    const patch = unchecked<Partial<FactorySettings>>(callsOf(api.saveFactorySettings)[0]?.[1]);
    expect(Object.keys(patch).filter((key) => key !== 'resources' && key !== 'concurrency')).toEqual([]);
  });

  test('a blank in one field is told in the singular, a blank hour counts only when the hours are limited, and the note goes at the next change', async () => {
    setup(settingsOf({ hours: { from: 8, to: 17 } }));
    fireEvent.change(screen.getByLabelText('From hour'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '2' } });
    save();
    expect(await screen.findByText('Left as it was, because it was blank: Hours.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '4' } });
    expect(screen.queryByText(/Left as/)).toBeNull();
  });

  test('a number the engine fits to its limits is named after the save, with what was typed and what it became', async () => {
    const { api } = setup(settingsOf(), [A, B], { saveFactorySettings: vi.fn((_id: string, patch: Partial<FactorySettings>) => Promise.resolve({ ok: true, settings: normalizeFactorySettings({ ...settingsOf(), ...patch }) })) });
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '99' } });
    fireEvent.change(screen.getByLabelText('Max rounds'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Daily jobs'), { target: { value: '2.4' } });
    fireEvent.change(screen.getByLabelText('Judge budget'), { target: { value: '-1' } });
    fireEvent.change(screen.getByLabelText('Highest load per CPU'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Lowest free memory in MB'), { target: { value: '512' } });
    save();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.getByText(`Changed to fit the limits: Concurrency 99 to 8, Highest load per CPU 9 to 4, Max rounds 9 to 5, Daily jobs 2.4 to 2, Judge budget -1 to ${settingsOf().budgets.judgeUsd}.`)).toBeInTheDocument();
    expect(api.saveFactorySettings).toHaveBeenCalledTimes(1);
    // The note goes at the next change.
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '4' } });
    expect(screen.queryByText(/Changed to fit/)).toBeNull();
  });

  test('hours that are not whole hours of the day are named as turned into any time', async () => {
    setup(settingsOf(), [A, B], { saveFactorySettings: vi.fn((_id: string, patch: Partial<FactorySettings>) => Promise.resolve({ ok: true, settings: normalizeFactorySettings({ ...settingsOf(), ...patch }) })) });
    fireEvent.click(screen.getByLabelText('Any time'));
    fireEvent.change(screen.getByLabelText('To hour'), { target: { value: '25' } });
    save();
    expect(await screen.findByText('Changed to fit the limits: Hours 9-25 to any time.')).toBeInTheDocument();
  });

  test('a save the engine kept as sent says nothing of limits, and a blank and a fitted number are both told', async () => {
    setup(settingsOf(), [A, B], { saveFactorySettings: vi.fn((_id: string, patch: Partial<FactorySettings>) => Promise.resolve({ ok: true, settings: normalizeFactorySettings({ ...settingsOf(), ...patch }) })) });
    fireEvent.change(screen.getByLabelText('Concurrency'), { target: { value: '2' } });
    save();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(screen.queryByText(/Changed to fit/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Max rounds'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Daily jobs'), { target: { value: '500' } });
    save();
    expect(await screen.findByText('Changed to fit the limits: Daily jobs 500 to 50.')).toBeInTheDocument();
    expect(screen.getByText('Left as it was, because it was blank: Max rounds.')).toBeInTheDocument();
  });

  test('a folder saves only its own protected paths when the engine lists the built-in ones, and a saved list that held them does not show them', async () => {
    const view = { path: A, baseBranch: 'main', baseAuto: false, checkCommand: '', checkAuto: false, submodules: false, builtInPaths: ['.github/**', '.githooks/**'] };
    const held = settingsOf({ folders: { [A]: { ...defaultFolderSettings(), protectedPaths: ['.github/**', 'docs/**', '.githooks/**'] } } });
    const { api } = setup(held, [A], {}, { folderViews: [view] });
    expect(screen.getByLabelText<HTMLTextAreaElement>('Protected paths').value).toBe('docs/**');
    fireEvent.change(screen.getByLabelText('Setup command'), { target: { value: 'npm ci' } });
    save();
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    const folders = unchecked<Partial<FactorySettings>>(callsOf(api.saveFactorySettings)[0]?.[1]).folders;
    expect(folders?.[A]?.protectedPaths).toEqual(['docs/**']);
  });

  test('the models, budgets, hours and a folder', async () => {
    const { api } = setup();
    fireEvent.change(screen.getByLabelText('Model for spec'), { target: { value: 'fable' } });
    fireEvent.change(screen.getByLabelText('Judge budget'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Build budget'), { target: { value: '20' } });
    fireEvent.click(screen.getByLabelText('Any time'));
    fireEvent.change(screen.getByLabelText('From hour'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('To hour'), { target: { value: '19' } });
    fireEvent.change(must(screen.getAllByLabelText('Check command').pop()), { target: { value: 'make' } });
    fireEvent.change(screen.getByLabelText('Default folder'), { target: { value: A } });
    fireEvent.change(screen.getByLabelText('Trusted bots'), { target: { value: 'sentry, renovate' } });
    save();
    await screen.findByText('Saved');
    const patch = unchecked<Partial<FactorySettings>>(callsOf(api.saveFactorySettings)[0]?.[1]);
    expect(patch).toMatchObject({
      models: { intake: 'opus', spec: 'fable', build: 'sonnet', approve: 'opus' },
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
    fireEvent.change(must(screen.getAllByLabelText('Check command').pop()), { target: { value: 'make' } });
    save();
    await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalled());
    const patch = unchecked<Partial<FactorySettings>>(callsOf(api.saveFactorySettings)[0]?.[1]);
    expect(patch.folders?.[B]?.checkCommand).toBe('make');
  });
});

describe('concurrency', () => {
  const input = (label: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(label);

  test('is free from the first job, up to the highest one', () => {
    setup(settingsOf({ concurrency: 3, maxConcurrency: 8 }), [A]);
    expect(input('Concurrency').disabled).toBe(false);
    expect(input('Concurrency').max).toBe('8');
    expect(screen.getByText('Jobs that run at once (1-8).')).toBeInTheDocument();
    expect(input('Highest concurrency').value).toBe('8');
  });

  test('without a highest value in the settings the field stops at 8, as the engine does', () => {
    setup(storedSettingsOf(), [A]);
    expect(input('Highest concurrency').value).toBe('8');
    expect(input('Concurrency').max).toBe('8');
    fireEvent.change(input('Highest concurrency'), { target: { value: '' } });
    expect(input('Concurrency').max).toBe('8');
  });

  test("warns above 3, and the highest value moves the field's ceiling", async () => {
    const { api } = setup(settingsOf({ concurrency: 3 }), [A]);
    expect(screen.queryByText(/More jobs at once/)).toBeNull();
    fireEvent.change(input('Highest concurrency'), { target: { value: '12' } });
    fireEvent.change(input('Concurrency'), { target: { value: '5' } });
    expect(screen.getByText('More jobs at once use more of your quota and of this computer')).toBeInTheDocument();
    expect(input('Concurrency').max).toBe('12');
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { concurrency: 5, maxConcurrency: 12 });
  });
});

describe('the machine room', () => {
  test("starts blank while the engine's own values hold, and saves nothing until both numbers are known", async () => {
    const { api } = setup(storedSettingsOf(), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Highest load per CPU').value).toBe('');
    fireEvent.change(screen.getByLabelText('Highest load per CPU'), { target: { value: '1.5' } });
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', {});
  });

  test("shows the engine's own numbers when the settings come normalized", () => {
    setup(settingsOf(), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Highest load per CPU').value).toBe('0.9');
    expect(screen.getByLabelText<HTMLInputElement>('Lowest free memory in MB').value).toBe('1024');
  });

  test('saves both numbers once both are typed', async () => {
    const { api } = setup(storedSettingsOf(), [A]);
    fireEvent.change(screen.getByLabelText('Highest load per CPU'), { target: { value: '1.5' } });
    fireEvent.change(screen.getByLabelText('Lowest free memory in MB'), { target: { value: '2048' } });
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { resources: { maxLoadPerCpu: 1.5, minFreeMemoryMb: 2048 } });
  });

  test('shows what the settings hold, and a blank keeps it', async () => {
    const { api } = setup(settingsOf({ resources: { maxLoadPerCpu: 2, minFreeMemoryMb: 1024 } }), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Highest load per CPU').value).toBe('2');
    expect(screen.getByLabelText<HTMLInputElement>('Lowest free memory in MB').value).toBe('1024');
    fireEvent.change(screen.getByLabelText('Lowest free memory in MB'), { target: { value: '512' } });
    fireEvent.change(screen.getByLabelText('Highest load per CPU'), { target: { value: '' } });
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { resources: { maxLoadPerCpu: 2, minFreeMemoryMb: 512 } });
  });
});

describe('the models', () => {
  test('say what each phase is for, under the model and on hover, and mark the defaults', () => {
    setup(settingsOf({ models: { intake: 'opus', spec: 'opus', build: 'sonnet', approve: 'opus' } }), [A]);
    for (const stage of ['intake', 'spec', 'build', 'approve'] as const) {
      const select = screen.getByLabelText<HTMLSelectElement>(`Model for ${stage}`);
      expect(select.closest('label')?.title).toBe(PHASE_HELP[stage]);
      expect(document.getElementById(must(select.getAttribute('aria-describedby')))?.textContent).toBe(PHASE_HELP[stage]);
    }
    expect(screen.getAllByRole('option', { name: 'opus (default)' })).toHaveLength(3);
    expect(screen.getAllByRole('option', { name: 'sonnet (default)' })).toHaveLength(1);
    expect(screen.getAllByRole('option', { name: 'sonnet' })).toHaveLength(3);
    expect(screen.getByLabelText<HTMLSelectElement>('Model for build').value).toBe('sonnet');
  });
});

describe('the Gantt view', () => {
  test('is offered unless the settings turned it off, and the choice is saved', async () => {
    const { api } = setup(storedSettingsOf(), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Offer the Gantt view').checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Offer the Gantt view'));
    save();
    await screen.findByText('Saved');
    expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { gantt: false });
    cleanup();
    setup(settingsOf({ gantt: false }), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Offer the Gantt view').checked).toBe(false);
  });
});

describe('the folders the engine found', () => {
  const view = { path: A, baseBranch: 'trunk', baseAuto: true, checkCommand: 'npm test', checkAuto: true, submodules: false };

  test('an automatic base branch and check command are empty fields with what was found as their placeholder', () => {
    setup(settingsOf({ folders: { [A]: { ...defaultFolderSettings(), baseBranch: 'main' } } }), [A], {}, { folderViews: [view] });
    const base = screen.getByLabelText<HTMLInputElement>('Base branch');
    expect(base.value).toBe('');
    expect(base.placeholder).toBe('trunk');
    expect(screen.getByLabelText<HTMLInputElement>('Check command').placeholder).toBe('npm test');
    expect(screen.getByText(/Automatic: trunk, found in the repository/)).toBeInTheDocument();
  });

  test('a folder with no view shows what the settings hold: empty is automatic', () => {
    setup(settingsOf(), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Base branch').value).toBe('');
    cleanup();
    setup(settingsOf({ folders: { [A]: { ...defaultFolderSettings(), baseBranch: 'main' } } }), [A]);
    expect(screen.getByLabelText<HTMLInputElement>('Base branch').value).toBe('main');
  });

  test('typing overrides the automatic value, and saves it', async () => {
    const { api } = setup(settingsOf(), [A], {}, { folderViews: [view] });
    fireEvent.change(screen.getByLabelText('Base branch'), { target: { value: 'develop' } });
    expect(screen.queryByText(/Automatic: trunk/)).toBeNull();
    expect(screen.getByText(/Automatic: npm test, found in the repository/)).toBeInTheDocument();
    save();
    await screen.findByText('Saved');
    const patch = unchecked<Partial<FactorySettings>>(callsOf(api.saveFactorySettings)[0]?.[1]);
    expect(patch.folders?.[A]).toMatchObject({ baseBranch: 'develop', checkCommand: '' });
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

  test('Turn the factory off asks, then revokes the enable consent', async () => {
    const { api } = setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByText('Turn the factory off'));
    expect(confirm).toHaveBeenCalledWith('Turn the factory off for this project?');
    expect(api.factoryAction).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText('Turn the factory off'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'revoke', what: 'enable' }));
    expect(api.saveFactorySettings).not.toHaveBeenCalled();
  });

  test('a consent that was given offers its revocation instead of asking again', async () => {
    const at = '2026-12-01T00:00:00.000Z';
    const { api } = setup(settingsOf({ mergeConsentAt: at, unprotectedConsentAt: at, autopilotConsentAt: at }));
    expect(screen.queryByText('Allow merging alone...')).toBeNull();
    expect(screen.queryByText('Work without branch protection...')).toBeNull();
    fireEvent.click(screen.getByText('Revoke merging alone'));
    fireEvent.click(screen.getByText('Revoke working without branch protection'));
    fireEvent.click(screen.getByText('Revoke the autopilot consent'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledTimes(3));
    expect(callsOf(api.factoryAction).map((call) => fieldsOf(call[1]).what)).toEqual(['merge', 'unprotected', 'autopilot']);
  });

  test('with no autopilot consent there is nothing to revoke', () => {
    setup();
    expect(screen.queryByText('Revoke the autopilot consent')).toBeNull();
    expect(screen.queryByText('Revoke merging alone')).toBeNull();
  });

  test('a refused revocation shows its error', async () => {
    setup(settingsOf(), [A], { factoryAction: vi.fn().mockResolvedValue({ error: 'Busy.' }) });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByText('Turn the factory off'));
    expect(await screen.findByText('Busy.')).toBeInTheDocument();
  });
});
