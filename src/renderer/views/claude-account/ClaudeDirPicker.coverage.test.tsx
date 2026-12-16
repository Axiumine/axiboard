// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Choosing a Claude account (ClaudeDirPicker.tsx) beyond the first test: adding a folder (with the question the main
// process may ask), Browse, the dialogs a project and a new session open, and what they do with the answer.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { loadProjects, confirmOnTarget } = vi.hoisted(() => ({
  loadProjects: vi.fn<() => Promise<void>>(),
  confirmOnTarget: vi.fn<(message?: string) => boolean>(),
}));
vi.mock('../../app/shell/projects', () => ({ loadProjects }));
vi.mock('../../ui/overlay-target', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../ui/overlay-target')>()), confirmOnTarget }));

import { claudeAccounts } from '../../state/claude-accounts';
import { addClaudeFolder, ClaudeDirPicker, ClaudeFolderField, openNewAccountDialog, openProjectAccountPicker } from './ClaudeDirPicker';

const DEFAULT = { id: 'default', dir: '/home/me/.claude', label: '~/.claude', signedIn: true };
const WORK = { id: '/home/me/.claude-work', dir: '/home/me/.claude-work', label: '~/.claude-work', signedIn: false };

/** Clicks the button with this text inside act and lets what it started settle. */
const press = (text: string) => act(async () => { fireEvent.click(screen.getByText(text)); await Promise.resolve(); });

type Api = Record<'addClaudeFolder' | 'getClaudeAccounts' | 'chooseClaudeFolder' | 'updateProject', ReturnType<typeof vi.fn>>;
let api: Api;

beforeEach(() => {
  api = {
    addClaudeFolder: vi.fn(),
    getClaudeAccounts: vi.fn().mockResolvedValue({ accounts: [DEFAULT, WORK], current: 'default', pending: false }),
    chooseClaudeFolder: vi.fn(),
    updateProject: vi.fn().mockResolvedValue({}),
  };
  (window as unknown as { api: unknown }).api = api;
  claudeAccounts.set([DEFAULT, WORK]);
  loadProjects.mockReset();
  confirmOnTarget.mockReset();
});
afterEach(() => {
  // The dialogs the picker opens by itself live in roots of their own: Cancel takes each one down.
  for (const cancel of screen.queryAllByText('Cancel')) fireEvent.click(cancel);
  cleanup();
  claudeAccounts.set([]);
  delete (window as unknown as { api?: unknown }).api;
});

describe('addClaudeFolder', () => {
  test('adds the folder, reads the list again, and gives the account', async () => {
    api.addClaudeFolder.mockResolvedValue({ ok: true, id: '/home/me/.claude-new' });
    api.getClaudeAccounts.mockResolvedValue({ accounts: [DEFAULT], current: 'default', pending: false });
    await expect(addClaudeFolder('~/.claude-new')).resolves.toBe('/home/me/.claude-new');
    expect(api.addClaudeFolder).toHaveBeenCalledWith('~/.claude-new');
    expect(claudeAccounts.get()).toEqual([DEFAULT]);
  });

  test('when the main process asks, the user confirms and the folder is added anyway', async () => {
    api.addClaudeFolder.mockResolvedValueOnce({ confirm: 'Not a Claude folder. Use it?' }).mockResolvedValueOnce({ ok: true, id: 'x' });
    confirmOnTarget.mockReturnValue(true);
    await expect(addClaudeFolder('/odd')).resolves.toBe('x');
    expect(confirmOnTarget).toHaveBeenCalledWith('Not a Claude folder. Use it?');
    expect(api.addClaudeFolder).toHaveBeenLastCalledWith('/odd', true);
  });

  test('when the user declines, nothing is added and the error says to choose another', async () => {
    api.addClaudeFolder.mockResolvedValue({ confirm: 'Sure?' });
    confirmOnTarget.mockReturnValue(false);
    await expect(addClaudeFolder('/odd')).rejects.toThrow('Choose another folder.');
    expect(api.addClaudeFolder).toHaveBeenCalledTimes(1);
  });

  test('a refusal gives its reason; without one, a general message; an answer without an id is a failure', async () => {
    api.addClaudeFolder.mockResolvedValueOnce({ ok: false, error: 'Write the whole path' });
    await expect(addClaudeFolder('x')).rejects.toThrow('Write the whole path');
    api.addClaudeFolder.mockResolvedValueOnce({ ok: false });
    await expect(addClaudeFolder('x')).rejects.toThrow('The folder could not be added.');
    api.addClaudeFolder.mockResolvedValueOnce({ ok: true });
    await expect(addClaudeFolder('x')).rejects.toThrow('The folder could not be added.');
    api.addClaudeFolder.mockResolvedValueOnce(null);
    await expect(addClaudeFolder('x')).rejects.toThrow('The folder could not be added.');
  });
});

describe('ClaudeFolderField', () => {
  test('typing and Browse both give the folder; a cancelled Browse gives nothing', async () => {
    const onChange = vi.fn();
    render(<ClaudeFolderField value="~/a" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Claude folder'), { target: { value: '~/b' } });
    expect(onChange).toHaveBeenLastCalledWith('~/b');
    api.chooseClaudeFolder.mockResolvedValueOnce('/picked');
    fireEvent.click(screen.getByRole('button', { name: 'Browse…' }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('/picked'));
    onChange.mockClear();
    api.chooseClaudeFolder.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole('button', { name: 'Browse…' }));
    await waitFor(() => expect(api.chooseClaudeFolder).toHaveBeenCalledTimes(2));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('ClaudeDirPicker', () => {
  test('says what Automatic led to, and which accounts are not signed in', () => {
    render(<ClaudeDirPicker title="Claude account" current="" automatic="~/.claude" onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('local.sh or the shell: last time ~/.claude')).toBeInTheDocument();
    expect(screen.getByText('not signed in')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Automatic/ })).toBeChecked();
    cleanup();
    render(<ClaudeDirPicker title="Claude account" current="" automatic={null} onSave={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText('local.sh or the shell')).toBeInTheDocument();
  });

  test('a folder typed or browsed selects "New folder"; Save adds it, saves its account, closes', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    api.addClaudeFolder.mockResolvedValue({ ok: true, id: '/home/me/.claude-new' });
    render(<ClaudeDirPicker title="Claude account" current="default" automatic={null} onSave={onSave} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Claude folder'), { target: { value: '~/.claude-new' } });
    expect(screen.getByRole('radio', { name: /New folder/ })).toBeChecked();
    await press('Save');
    expect(onSave).toHaveBeenCalledWith('/home/me/.claude-new');
    expect(onClose).toHaveBeenCalledOnce();
  });

  test('an account chosen is saved as it is; Cancel closes without saving', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<ClaudeDirPicker title="Claude account" current="" automatic={null} onSave={onSave} onClose={onClose} />);
    fireEvent.click(screen.getByRole('radio', { name: /claude-work/ }));
    await press('Save');
    expect(onSave).toHaveBeenCalledWith(WORK.id);
    onClose.mockClear();
    cleanup();
    render(<ClaudeDirPicker title="Claude account" current="" automatic={null} onSave={onSave} onClose={onClose} />);
    fireEvent.click(screen.getByText('Cancel'));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

describe('openProjectAccountPicker', () => {
  type ProjectArg = Parameters<typeof openProjectAccountPicker>[0];
  const project = (extra: object = {}): ProjectArg => ({ id: 'p1', name: 'Demo', root: '/work/demo', ...extra });

  test('opens the dialog of the project with the account it has and what Automatic led to', async () => {
    api.getClaudeAccounts.mockResolvedValue({ accounts: [DEFAULT, WORK], current: 'default', pending: false, lastUsed: WORK.id });
    await openProjectAccountPicker(project({ claudeConfigDir: WORK.id }));
    expect(api.getClaudeAccounts).toHaveBeenCalledWith(null, '/work/demo');
    expect(screen.getByRole('heading', { name: 'Claude account — Demo' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^~\/\.claude-work/ })).toBeChecked();
    expect(screen.getByText('local.sh or the shell: last time ~/.claude-work')).toBeInTheDocument();
  });

  test('saving updates the project, remembers the account in it, and reads the projects again', async () => {
    const demo: ProjectArg = project();
    await openProjectAccountPicker(demo);
    fireEvent.click(screen.getByRole('radio', { name: /claude-work/ }));
    await press('Save');
    expect(api.updateProject).toHaveBeenCalledWith('p1', { claudeConfigDir: WORK.id });
    expect(demo).toMatchObject({ claudeConfigDir: WORK.id });
    expect(loadProjects).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('a refusal of the main process shows in the dialog, which stays open; Automatic saves null', async () => {
    api.getClaudeAccounts.mockRejectedValue(new Error('offline'));
    const demo: ProjectArg = project({ claudeConfigDir: WORK.id });
    await openProjectAccountPicker(demo);
    expect(screen.getByText('local.sh or the shell')).toBeInTheDocument();
    api.updateProject.mockResolvedValueOnce({ error: 'Project is read only' });
    await press('Save');
    expect(screen.getByRole('alert')).toHaveTextContent('Project is read only');
    expect(demo.claudeConfigDir).toBe(WORK.id);
    expect(loadProjects).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: /Automatic/ }));
    api.updateProject.mockResolvedValueOnce(undefined);
    await press('Save');
    expect(api.updateProject).toHaveBeenLastCalledWith('p1', { claudeConfigDir: null });
    expect(demo.claudeConfigDir).toBeNull();
  });
});

describe('openNewAccountDialog', () => {
  test('adds the folder written, closes, and starts a session with the account', async () => {
    const onStart = vi.fn();
    api.addClaudeFolder.mockResolvedValue({ ok: true, id: '/home/me/.claude-new' });
    openNewAccountDialog(onStart);
    expect(screen.getByRole('heading', { name: 'New Claude account' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Claude folder'), { target: { value: '~/.claude-new' } });
    await press('Start session');
    expect(onStart).toHaveBeenCalledWith('/home/me/.claude-new');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  test('a folder that cannot be added keeps the dialog open with the reason; Cancel closes it', async () => {
    const onStart = vi.fn();
    api.addClaudeFolder.mockResolvedValue({ ok: false, error: 'No such folder' });
    openNewAccountDialog(onStart);
    await press('Start session');
    expect(screen.getByRole('alert')).toHaveTextContent('No such folder');
    expect(onStart).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Cancel'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
