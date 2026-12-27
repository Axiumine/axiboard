// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { FactoryModels } from '../../../common/ipc/factory-api';
import { showModelPicker } from './ModelPicker';
import { installApi, restoreApi } from './panels.scenarios';
import { deferred, modelOf } from './provider.scenarios';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
});

const list = (over: Partial<FactoryModels> = {}): FactoryModels => ({
  models: [
    modelOf(),
    modelOf({ id: 'beta/chat:free', name: 'Beta Chat', free: true, promptUsd: 0, completionUsd: 0, contextLength: 32_000 }),
    modelOf({ id: 'gamma/plain', name: 'Gamma Plain', tools: false, promptUsd: null, completionUsd: null, contextLength: null }),
    modelOf({ id: 'delta/old', name: 'Delta Old', expiresAt: '2027-01-31T00:00:00.000Z' }),
  ],
  readAt: '2026-12-18T10:00:00.000Z',
  stale: false,
  ...over,
});

async function open(answer: unknown = list(), current: string | null = null) {
  const factoryModels = answer instanceof Error ? vi.fn().mockRejectedValue(answer) : vi.fn().mockResolvedValue(answer);
  installApi({ factoryModels });
  const onPick = vi.fn();
  showModelPicker({ current, onPick });
  await screen.findByRole('dialog', { name: 'Choose an OpenRouter model' });
  return { factoryModels, onPick };
}

describe('the list', () => {
  test('is read from OpenRouter when the dialog opens, with the price, context and tools of each model', async () => {
    const pending = deferred<unknown>();
    const slow = vi.fn().mockReturnValue(pending.promise);
    installApi({ factoryModels: slow });
    showModelPicker({ current: null, onPick: vi.fn() });
    expect(screen.getByText('Loading the models...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    await act(async () => {
      pending.resolve(list());
      await pending.promise;
    });
    const factoryModels = slow;
    await screen.findByText('Acme Coder');
    expect(factoryModels).toHaveBeenCalledWith('openrouter', { refresh: false });
    expect(screen.queryByText('Loading the models...')).toBeNull();
    const rows = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
    expect(rows.map((cells) => cells.slice(1, 5))).toEqual([
      ['$0.40', '$1.20', '128k', 'yes'],
      ['free', 'free', '32k', 'yes'],
      ['?', '?', '?', 'no'],
      ['$0.40', '$1.20', '128k', 'yes'],
    ]);
    expect(screen.getByText(/^Read /)).toBeInTheDocument();
    expect(screen.queryByText(/older copy/)).toBeNull();
  });

  test('says when it is an older copy', async () => {
    await open(list({ stale: true }));
    expect(await screen.findByText(/older copy/)).toBeInTheDocument();
  });

  test('a model that cannot call tools cannot be chosen, and says why', async () => {
    const { onPick } = await open();
    const button = await screen.findByRole('button', { name: 'Choose Gamma Plain' });
    expect(button).toBeDisabled();
    expect(button.title).toMatch(/cannot call tools/);
    fireEvent.click(button);
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Choose Acme Coder' }).title).toBe('');
  });

  test('a model that goes away warns with its date', async () => {
    await open();
    const note = await screen.findByRole('note');
    expect(note.textContent).toBe('Expires 2027-01-31');
  });

  test('says the model is chosen now', async () => {
    await open(list(), 'beta/chat:free');
    expect(await screen.findByRole('button', { name: 'Choose Beta Chat' })).toHaveTextContent('Chosen');
    expect(screen.getByRole('button', { name: 'Choose Acme Coder' })).toHaveTextContent('Choose');
  });
});

describe('the filters', () => {
  test('Free only keeps the free models and warns about their data policy; All brings the rest back', async () => {
    await open();
    await screen.findByText('Acme Coder');
    fireEvent.click(screen.getByRole('button', { name: 'Free only' }));
    expect(screen.queryByText('Acme Coder')).toBeNull();
    expect(screen.getByText('Beta Chat')).toBeInTheDocument();
    expect(screen.getByText(/data policy is not guaranteed.*about 50 free requests a day/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Free only' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Acme Coder')).toBeInTheDocument();
    expect(screen.queryByText(/data policy/)).toBeNull();
  });

  test('the filter box narrows the list, and says so when nothing is left', async () => {
    await open();
    await screen.findByText('Acme Coder');
    fireEvent.change(screen.getByLabelText('Filter models'), { target: { value: 'gamma' } });
    expect(screen.queryByText('Acme Coder')).toBeNull();
    expect(screen.getByText('Gamma Plain')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter models'), { target: { value: 'nothing like it' } });
    expect(screen.getByText('No model matches.')).toBeInTheDocument();
  });
});

describe('choosing', () => {
  test('gives the id of the model and closes the dialog', async () => {
    const { onPick } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Choose Beta Chat' }));
    expect(onPick).toHaveBeenCalledWith('beta/chat:free');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('Close, Escape and Cmd+Enter close it without choosing', async () => {
    const { onPick } = await open();
    await screen.findByText('Acme Coder');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    showModelPicker({ current: null, onPick });
    await screen.findByText('Acme Coder');
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
  });
});

describe('Refresh', () => {
  test('reads the list again, and is off while it reads', async () => {
    const { factoryModels } = await open();
    await screen.findByText('Acme Coder');
    const pending = deferred<unknown>();
    factoryModels.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(factoryModels).toHaveBeenLastCalledWith('openrouter', { refresh: true });
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeDisabled();
    expect(screen.getByText('Acme Coder')).toBeInTheDocument();
    await act(async () => {
      pending.resolve(list({ models: [modelOf({ id: 'new/one', name: 'New One' })], stale: true }));
      await pending.promise;
    });
    expect(await screen.findByText('New One')).toBeInTheDocument();
    expect(screen.queryByText('Acme Coder')).toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled();
  });

  test('an answer that comes after the dialog closed is dropped', async () => {
    const { factoryModels } = await open();
    await screen.findByText('Acme Coder');
    const pending = deferred<unknown>();
    factoryModels.mockReturnValueOnce(pending.promise);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    await act(async () => {
      pending.resolve(list());
      await pending.promise;
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('when the list cannot be read', () => {
  test('an answer with an error shows it, with no table', async () => {
    await open({ error: 'No network' });
    expect(await screen.findByText('No network')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Loading the models...')).toBeNull();
  });

  test('a call that throws shows its message, and Refresh tries again', async () => {
    const { factoryModels } = await open(new Error('Offline'));
    expect(await screen.findByText('Offline')).toBeInTheDocument();
    factoryModels.mockResolvedValue(list());
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText('Acme Coder')).toBeInTheDocument();
    expect(screen.queryByText('Offline')).toBeNull();
  });
});
