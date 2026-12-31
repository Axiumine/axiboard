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
  Object.assign(window, { api: { startSquad, getAgentSquads: () => Promise.resolve(SQUADS) } });
  return startSquad;
};
const row = { members: [], how: '', origin: 'default', usedBy: [], problem: '' };
const SQUADS = {
  squads: [
    { ...row, id: 'bug-squad', name: 'Bug squad', purpose: 'Finds and fixes', sessions: 4 },
    { ...row, id: 'lost-squad', name: 'Lost squad', purpose: 'Gone', sessions: 2, problem: 'An agent has the same name.' },
  ],
  changedDefaults: 0,
  leadCli: 'codex',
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

test('a squad of agents is offered beside the presets: one session leads it, with the CLI of the user', async () => {
  const startSquad = starting(vi.fn().mockResolvedValue({ sessions: [{}] }));
  showSquadDialog(PROJECT);
  const preset = instance(document.getElementById('sq-preset'), HTMLSelectElement);
  await vi.waitFor(() => expect([...preset.options].map(({ value }) => value)).toEqual(['pair', 'trio', 'star', 'bug-squad']));
  fireEvent.change(preset, { target: { value: 'bug-squad' } });
  expect(screen.getByText(/^Finds and fixes\. One session leads it .*: 4 more sessions at most\.$/)).toBeTruthy();
  expect([...document.querySelectorAll<HTMLSelectElement>('#sq-members select')].map(({ dataset, value }) => [dataset.member, value])).toEqual([['lead', 'claude']]);
  fireEvent.change(instance(document.getElementById('sq-goal'), HTMLTextAreaElement), { target: { value: 'the crash' } });
  fireEvent.click(screen.getByText('Start squad'));
  expect(startSquad).toHaveBeenCalledWith({ projectId: 'p', trackId: null, presetId: 'bug-squad', goal: 'the crash', clis: { lead: 'claude' } });
  await vi.waitFor(() => expect(document.querySelector('.schedule-dialog')).toBeNull());
});

test('it opens on the squad it was asked for, whose lead has the CLI of the user once the squads are read', async () => {
  const startSquad = starting(vi.fn().mockResolvedValue({ sessions: [{}] }));
  showSquadDialog(PROJECT, 'bug-squad');
  const preset = instance(document.getElementById('sq-preset'), HTMLSelectElement);
  await vi.waitFor(() => expect(preset.value).toBe('bug-squad'));
  expect(document.querySelector<HTMLSelectElement>('#sq-members select')?.value).toBe('codex');
  expect(screen.getByText(/^Finds and fixes\./)).toBeTruthy();
  fireEvent.change(instance(document.getElementById('sq-goal'), HTMLTextAreaElement), { target: { value: 'the crash' } });
  fireEvent.click(screen.getByText('Start squad'));
  expect(startSquad).toHaveBeenCalledWith({ projectId: 'p', trackId: null, presetId: 'bug-squad', goal: 'the crash', clis: { lead: 'codex' } });
  await vi.waitFor(() => expect(document.querySelector('.schedule-dialog')).toBeNull());
});

test('a dialog that is closed before the squads come, or that gets none, is as it was', async () => {
  let give: (value: unknown) => void = () => {};
  Object.assign(window, { api: { getAgentSquads: () => new Promise((resolve) => (give = resolve)) } });
  showSquadDialog(PROJECT);
  fireEvent.keyDown(document, { key: 'Escape' });
  await act(async () => {
    give(SQUADS);
    await Promise.resolve();
  });
  expect(document.querySelector('.schedule-dialog')).toBeNull();
  Object.assign(window, { api: { getAgentSquads: () => Promise.resolve({ error: 'no' }) } });
  showSquadDialog(PROJECT);
  await act(() => Promise.resolve());
  expect(document.querySelector('optgroup')).toBeNull();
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
