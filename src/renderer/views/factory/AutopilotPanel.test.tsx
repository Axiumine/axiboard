// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AutopilotPanel } from './AutopilotPanel';
import { AUTOPILOT_POINTS } from './consent-text';
import { installApi, restoreApi, settingsOf } from './panels.scenarios';
import type { FactorySettings } from '../../../common/factory/types';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
});

function setup(settings: Partial<FactorySettings>, calls: Parameters<typeof installApi>[0] = {}) {
  const api = installApi({
    saveFactorySettings: vi.fn().mockResolvedValue({ ok: true }),
    factoryAction: vi.fn().mockResolvedValue({ ok: true }),
    ...calls,
  });
  render(<AutopilotPanel projectId="p1" projectName="Demo" settings={settingsOf(settings)} />);
  return api;
}

const toggle = (): HTMLInputElement => screen.getByRole<HTMLInputElement>('switch', { name: 'Autopilot' });

test('says in one line what it does', () => {
  setup({});
  expect(screen.getByText('Starts marked items, new labeled issues and production errors by itself, within the quota and slot limits.')).toBeInTheDocument();
  expect(toggle().checked).toBe(false);
});

test('What it does... opens and closes the six points', () => {
  setup({});
  expect(screen.queryByText(/What starts by itself/)).toBeNull();
  fireEvent.click(screen.getByText('What it does...'));
  for (const point of AUTOPILOT_POINTS) expect(screen.getByText(point)).toBeInTheDocument();
  expect(screen.getByText('What it does...').getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByText('What it does...'));
  expect(screen.queryByText(/What starts by itself/)).toBeNull();
});

test('turning it on without the consent opens the consent and saves nothing', () => {
  const api = setup({});
  fireEvent.click(toggle());
  expect(screen.getByRole('dialog', { name: 'Turn on the autopilot — Demo' })).toBeInTheDocument();
  expect(api.saveFactorySettings).not.toHaveBeenCalled();
  expect(toggle().checked).toBe(false);
});

test('with the consent, on and off are saved', async () => {
  const api = setup({ autopilotConsentAt: '2026-12-18T08:00:00.000Z' });
  fireEvent.click(toggle());
  await waitFor(() => expect(api.saveFactorySettings).toHaveBeenCalledWith('p1', { autopilot: true }));
  document.body.innerHTML = '';
  render(<AutopilotPanel projectId="p1" projectName="Demo" settings={settingsOf({ autopilot: true, autopilotConsentAt: '2026-12-18T08:00:00.000Z' })} />);
  expect(toggle().checked).toBe(true);
  fireEvent.click(toggle());
  await waitFor(() => expect(api.saveFactorySettings).toHaveBeenLastCalledWith('p1', { autopilot: false }));
});

test('a refused save shows its error', async () => {
  setup({ autopilotConsentAt: '2026-12-18T08:00:00.000Z' }, { saveFactorySettings: vi.fn().mockResolvedValue({ error: 'Disk full.' }) });
  fireEvent.click(toggle());
  expect(await screen.findByText('Disk full.')).toBeInTheDocument();
});

test('on Windows and Linux it says it works only while Axiboard is open', () => {
  for (const platform of ['win32', 'linux']) {
    const api = setup({}) as unknown as { platform?: string };
    api.platform = platform;
    cleanup();
    render(<AutopilotPanel projectId="p1" projectName="Demo" settings={settingsOf({})} />);
    expect(screen.getByText('Works only while Axiboard is open.')).toBeInTheDocument();
    cleanup();
  }
});

test('on a Mac it says nothing of the kind', () => {
  const api = setup({}) as unknown as { platform?: string };
  api.platform = 'darwin';
  cleanup();
  render(<AutopilotPanel projectId="p1" projectName="Demo" settings={settingsOf({})} />);
  expect(screen.queryByText('Works only while Axiboard is open.')).toBeNull();
});
