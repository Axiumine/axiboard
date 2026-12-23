// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Claude Code: the account folders (list, Forget, Add) and the words that depend on how many accounts there are.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ClaudeSection } from './ClaudeSection';
import { claudeAccounts } from '../../state/claude-accounts';

const DEFAULT = { id: 'default', label: '~/.claude', dir: '/home/u/.claude', signedIn: true };
const WORK = { id: 'work', label: '~/.claude-work', dir: '/home/u/.claude-work', signedIn: false };

type Api = Record<string, ReturnType<typeof vi.fn>>;
const setApi = (api: unknown) => { Reflect.set(window, 'api', api); };

function useApi(extra: Api = {}): Api {
  const api: Api = {
    getClaudeAccounts: vi.fn().mockResolvedValue({ accounts: [DEFAULT, WORK] }),
    forgetClaudeFolder: vi.fn().mockResolvedValue({ ok: true }),
    addClaudeFolder: vi.fn().mockResolvedValue({ ok: true, id: 'new' }),
    ...extra,
  };
  setApi(api);
  return api;
}

beforeEach(() => { claudeAccounts.set([DEFAULT, WORK]); });
afterEach(() => { cleanup(); setApi(undefined); claudeAccounts.set([]); });

test('every account is listed; the default one cannot be forgotten, one that is not signed in says so', () => {
  useApi();
  render(<ClaudeSection />);
  expect(screen.getByText('~/.claude').getAttribute('title')).toBe('/home/u/.claude');
  expect(screen.getAllByText('not signed in')).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'Forget' })).toHaveLength(1);
  expect(screen.getByText(/of the other accounts/)).toBeTruthy();
});

test('Forget stops using the folder and reads the list again', async () => {
  const api = useApi();
  render(<ClaudeSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
  await waitFor(() => expect(api.getClaudeAccounts).toHaveBeenCalledTimes(1));
  expect(api.forgetClaudeFolder).toHaveBeenCalledWith('work');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('Forget shows why the folder was not forgotten, with the answer\'s words or its own', async () => {
  const api = useApi({ forgetClaudeFolder: vi.fn().mockResolvedValueOnce({ ok: false, error: 'It is in use.' }).mockResolvedValueOnce(null) });
  render(<ClaudeSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
  expect((await screen.findByRole('alert')).textContent).toBe('It is in use.');
  fireEvent.click(screen.getByRole('button', { name: 'Forget' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('The folder could not be forgotten.'));
  expect(api.getClaudeAccounts).not.toHaveBeenCalled();
});

test('Add is off for an empty folder, then adds the folder and empties the field', async () => {
  const api = useApi();
  render(<ClaudeSection />);
  const add = screen.getByRole<HTMLButtonElement>('button', { name: 'Add' });
  const input = screen.getByLabelText<HTMLInputElement>('Claude folder');
  expect(add.disabled).toBe(true);
  fireEvent.change(input, { target: { value: '  ~/.claude-new  ' } });
  expect(add.disabled).toBe(false);
  fireEvent.click(add);
  await waitFor(() => expect(input.value).toBe(''));
  expect(api.addClaudeFolder).toHaveBeenCalledWith('  ~/.claude-new  ');
});

test('Add shows what is wrong with the folder', async () => {
  useApi({ addClaudeFolder: vi.fn().mockResolvedValue({ ok: false, error: 'Not a folder.' }) });
  render(<ClaudeSection />);
  fireEvent.change(screen.getByLabelText('Claude folder'), { target: { value: '/nope' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Not a folder.');
  expect((screen.getByLabelText<HTMLInputElement>('Claude folder')).value).toBe('/nope');
});
