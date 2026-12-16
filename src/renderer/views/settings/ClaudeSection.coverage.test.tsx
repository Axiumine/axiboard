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
const setApi = (api: unknown) => { (window as unknown as { api: unknown }).api = api; };

function useApi(extra: Api = {}): Api {
  const api: Api = {
    getSideAnswers: vi.fn().mockResolvedValue({ on: false, file: '/answers.jsonl' }),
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

test('with one account the hook text does not speak of others', () => {
  claudeAccounts.set([DEFAULT]);
  useApi();
  render(<ClaudeSection />);
  expect(screen.queryByText(/of the other accounts/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Forget' })).toBeNull();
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

const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: 'Save /btw answers' });

test('a failed read of Claude\'s settings leaves the switch off', async () => {
  const api = useApi({ getSideAnswers: vi.fn().mockRejectedValue(new Error('unreadable')) });
  render(<ClaudeSection />);
  await waitFor(() => expect(api.getSideAnswers).toHaveBeenCalled());
  await Promise.resolve();
  expect(box().disabled).toBe(true);
});

test('an answer that comes after the section left is not applied, and an empty answer changes nothing', async () => {
  let resolve: (value: unknown) => void = () => {};
  useApi({ getSideAnswers: vi.fn(() => new Promise((r) => { resolve = r; })) });
  const { unmount } = render(<ClaudeSection />);
  unmount();
  resolve({ on: true, file: '/late.jsonl' });
  await Promise.resolve();

  const api = useApi({ setSideAnswers: vi.fn().mockResolvedValue(undefined) });
  render(<ClaudeSection />);
  await waitFor(() => expect(box().disabled).toBe(false));
  fireEvent.click(box());
  await waitFor(() => expect(api.setSideAnswers).toHaveBeenCalledWith(true));
  await waitFor(() => expect(box().disabled).toBe(false));
  expect(box().checked).toBe(false);
});

test('a switch that cannot save says why under the description, and the old state stays', async () => {
  useApi({ setSideAnswers: vi.fn().mockRejectedValue(new Error('disk full')) });
  render(<ClaudeSection />);
  await waitFor(() => expect(box().disabled).toBe(false));
  fireEvent.click(box());
  expect((await screen.findByRole('alert')).textContent).toBe('disk full');
  expect(box().checked).toBe(false);
});

test('a change that arrives before Claude\'s settings were read has nothing to show an error on', async () => {
  const api = useApi({ getSideAnswers: vi.fn(() => new Promise(() => {})), setSideAnswers: vi.fn().mockRejectedValue(new Error('early')) });
  render(<ClaudeSection />);
  const input = box();
  const key = Object.keys(input).find((name) => name.startsWith('__reactProps'));
  const props = (input as unknown as Record<string, { onChange(event: unknown): void }>)[key ?? ''] as { onChange(event: unknown): void } | undefined;
  if (!props) throw new Error('no props');
  props.onChange({ target: { checked: true } });
  await waitFor(() => expect(api.setSideAnswers).toHaveBeenCalledWith(true));
  await waitFor(() => expect(box().disabled).toBe(true));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('in a tab that changes while still hidden, nothing is read until it shows', async () => {
  const api = useApi();
  const { container } = render(<div className="settings-pane" hidden><ClaudeSection /></div>);
  const pane = container.firstElementChild as HTMLElement;
  pane.setAttribute('hidden', 'until-found');
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(api.getSideAnswers).not.toHaveBeenCalled();
  pane.hidden = false;
  await waitFor(() => expect(api.getSideAnswers).toHaveBeenCalledTimes(1));
});
