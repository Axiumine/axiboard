// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "New squad" dialog's edges: closing while the squad starts, and the presets read from a module with no default export.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';

const stubs = vi.hoisted(() => ({ loadProjects: vi.fn(), alertOnTarget: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: stubs.loadProjects }));
vi.mock('../../ui/overlay-target', async (orig) => ({ ...(await orig<object>()), alertOnTarget: stubs.alertOnTarget }));

import { showSquadDialog } from './squad-dialog';
import { instance } from '../../../../testing/must';

/** Puts a window.api whose start-squad is `startSquad` on the page, and gives it back. */
const starting = (startSquad: Mock<(request: unknown) => unknown>): Mock<(request: unknown) => unknown> => {
  Object.assign(window, { api: { startSquad } });
  return startSquad;
};
const PROJECT = {
  id: 'p',
  name: 'Demo',
  tracks: [
    { id: 't', name: 'Track', status: 'open' },
    { id: 'u', name: 'Old', status: 'done' },
  ],
};

beforeEach(() => {
  stubs.loadProjects.mockReset();
  stubs.alertOnTarget.mockReset();
  starting(vi.fn().mockResolvedValue({ sessions: [{}] }));
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'api');
  vi.doUnmock('../../../common/squad-presets');
  vi.resetModules();
});

test('closing while the squad starts leaves the second close with nothing to do', async () => {
  let finish: (value: unknown) => void = () => {};
  const startSquad = starting(
    vi.fn(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
  );
  showSquadDialog(PROJECT);
  fireEvent.change(instance(document.getElementById('sq-goal'), HTMLTextAreaElement), { target: { value: 'ship it' } });
  fireEvent.click(screen.getByText('Start squad'));
  expect(startSquad).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(document.querySelector('.schedule-dialog')).toBeNull();
  await act(async () => {
    finish({ sessions: [{}] });
    await Promise.resolve();
  });
  expect(stubs.loadProjects).toHaveBeenCalledTimes(1);
});

test('a squad that started some sessions and not others closes and says what did not start', async () => {
  starting(vi.fn().mockResolvedValue({ sessions: [{}], error: 'one failed' }));
  showSquadDialog(PROJECT);
  fireEvent.change(instance(document.getElementById('sq-goal'), HTMLTextAreaElement), { target: { value: 'goal' } });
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
  expect(options.map((o) => o.value)).toEqual(['pair']);
  expect(document.querySelectorAll('select[data-member]')).toHaveLength(1);
});
