// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "New squad" dialog's edges: closing while the squad starts, and the presets read from a module with no default export.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const stubs = vi.hoisted(() => ({ loadProjects: vi.fn(), alertOnTarget: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: stubs.loadProjects }));
vi.mock('../../ui/overlay-target', async (orig) => ({ ...(await orig<object>()), alertOnTarget: stubs.alertOnTarget }));

import { showSquadDialog } from './squad-dialog';

const w = window as unknown as { api?: Record<string, ReturnType<typeof vi.fn>> };
const PROJECT = { id: 'p', name: 'Demo', tracks: [{ id: 't', name: 'Track', status: 'open' }, { id: 'u', name: 'Old', status: 'done' }] };

beforeEach(() => {
  stubs.loadProjects.mockReset();
  stubs.alertOnTarget.mockReset();
  w.api = { startSquad: vi.fn().mockResolvedValue({ sessions: [{}] }) };
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  delete w.api;
  vi.doUnmock('../../../common/squad-presets');
  vi.resetModules();
});

test('closing while the squad starts leaves the second close with nothing to do', async () => {
  let finish: (value: unknown) => void = () => {};
  w.api = { startSquad: vi.fn(() => new Promise((resolve) => { finish = resolve; })) };
  showSquadDialog(PROJECT);
  fireEvent.change(document.getElementById('sq-goal') as HTMLTextAreaElement, { target: { value: 'ship it' } });
  fireEvent.click(screen.getByText('Start squad'));
  expect(w.api.startSquad).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(document.querySelector('.schedule-dialog')).toBeNull();
  await act(async () => { finish({ sessions: [{}] }); await Promise.resolve(); });
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
});

test('a squad that started some sessions and not others closes and says what did not start', async () => {
  w.api = { startSquad: vi.fn().mockResolvedValue({ sessions: [{}], error: 'one failed' }) };
  showSquadDialog(PROJECT);
  fireEvent.change(document.getElementById('sq-goal') as HTMLTextAreaElement, { target: { value: 'goal' } });
  fireEvent.click(screen.getByText('Start squad'));
  await vi.waitFor(() => expect(stubs.alertOnTarget).toHaveBeenCalledWith('one failed'));
  expect(document.querySelector('.schedule-dialog')).toBeNull();
});

test('the presets are read from a module without a default export too', async () => {
  vi.resetModules();
  vi.doMock('../../../common/squad-presets', () => ({
    default: undefined,
    SQUAD_PRESETS: { pair: [{ name: 'lead', cli: 'claude' }] },
  }));
  const fresh = await import('./squad-dialog');
  fresh.showSquadDialog(PROJECT);
  const options = [...document.querySelectorAll<HTMLOptionElement>('#sq-preset option')];
  expect(options.map(o => o.value)).toEqual(['pair']);
  expect(document.querySelectorAll('select[data-member]')).toHaveLength(1);
});
