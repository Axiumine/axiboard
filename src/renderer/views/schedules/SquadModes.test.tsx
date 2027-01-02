// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a squad says which of its sessions would start with nothing to stop them: by the folder of the track
// chosen and the CLI of each.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { instance, must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));

import { showSquadDialog } from './squad-dialog';

const api = { getAgentSquads: vi.fn(), getScheduleContext: vi.fn(), getEffectiveSettings: vi.fn<(folder: string) => Promise<Record<string, unknown>>>(), startSquad: vi.fn() };
const PROJECT = { id: 'p', name: 'Demo', tracks: [{ id: 't', name: 'Track', status: 'open' }] };
const CLAUDE = 'Claude starts in Bypass: it runs everything without asking.';
const CODEX = 'Codex starts in Full Access: it runs with no sandbox.';

const flush = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
const notes = (): string[] => [...document.querySelectorAll('.bypass-mode')].map((note) => note.textContent);
async function choose(selector: string, value: string): Promise<void> {
  fireEvent.change(instance(must(document.querySelector(selector), selector), HTMLSelectElement), { target: { value } });
  await flush();
}
async function open(): Promise<void> {
  act(() => showSquadDialog(PROJECT));
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getAgentSquads.mockResolvedValue({ squads: [], changedDefaults: 0, leadCli: 'claude' });
  api.getScheduleContext.mockImplementation(({ trackId }: { trackId: string | null }) => Promise.resolve({ target: { projectPath: trackId ? '/work/track' : '/work/demo' } }));
  api.getEffectiveSettings.mockImplementation((folder: string) => Promise.resolve(folder === '/work/demo' ? { permissionMode: 'bypassPermissions', codexSandbox: 'danger-full-access' } : { permissionMode: 'auto' }));
  window.api = partly<typeof window.api>(api);
});
afterEach(() => {
  fireEvent.keyDown(document, { key: 'Escape' });
  cleanup();
  document.body.innerHTML = '';
});

test('each CLI of the squad is told once, and follows the one chosen for a session', async () => {
  await open();
  const members = document.querySelectorAll<HTMLSelectElement>('#sq-members select');
  for (const { dataset } of members) await choose(`select[data-member="${dataset.member}"]`, 'claude');
  expect(members.length).toBeGreaterThan(1);
  expect(notes()).toEqual([CLAUDE]);
  await choose(`select[data-member="${must(members[0]).dataset.member}"]`, 'codex');
  expect(notes()).toEqual([CODEX, CLAUDE]);
  expect(new Set(api.getEffectiveSettings.mock.calls.flat())).toEqual(new Set(['/work/demo']));
});

test("it is the folder of the track's sessions that counts", async () => {
  await open();
  expect(notes()).toContain(CLAUDE);
  await choose('#sq-track', 't');
  expect(api.getScheduleContext).toHaveBeenLastCalledWith({ projectId: 'p', trackId: 't' });
  expect(notes()).toEqual([]);
});

test('nothing is said when the folder cannot be read', async () => {
  api.getScheduleContext.mockResolvedValue({ error: 'No folder' });
  await open();
  expect(notes()).toEqual([]);
  api.getScheduleContext.mockRejectedValue(new Error('gone'));
  await choose('#sq-track', 't');
  expect(notes()).toEqual([]);
});
