// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command palette's Start a session…: the CLIs that are on, then the model (session-commands.ts).
import { beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ launched: [] as unknown[][] }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ launchTargetFor: (project: { id: string }) => ({ projectId: project.id }) }) }));
vi.mock('../dialogs/session-launch', () => ({ resolveDefaultSessionOptions: () => Promise.resolve({ permissions: 'ask' }) }));
vi.mock('../../app/shell/open-session', () => ({
  launchNewSession: (...args: unknown[]) => {
    h.launched.push(args);
    return Promise.resolve('s1');
  },
}));

import { must } from '../../../../testing/dom-query';
import type { PProject } from '../projects/types';
import { partly } from '../../../../testing/stand-in';
import { sessionCommands } from './session-commands';

const project = partly<PProject>({ id: 'p1', name: 'Shop', root: '/work/shop' });
const api = {
  getHarnesses: vi.fn((): Promise<{ id?: string; label?: string; enabled?: boolean }[] | null> => Promise.resolve([{ id: 'claude', label: 'Claude Code', enabled: true }, { id: 'codex', label: 'Codex' }, { id: 'opencode' }, { id: 'off', enabled: false }, { label: 'no id' }])),
  getCodexModels: vi.fn((): Promise<{ slug?: string; label?: string; visible?: boolean }[] | null> => Promise.resolve([{ slug: 'gpt-5', label: 'GPT-5', visible: true }, { slug: 'hidden', visible: false }, { slug: 'bare' }, { label: 'no slug' }])),
};

beforeEach(() => {
  h.launched = [];
  Object.assign(window, { api });
});

test('only in a project', () => {
  expect(sessionCommands(null)).toEqual([]);
  expect(sessionCommands(project).map((command) => command.label)).toEqual(['Start a session…']);
  expect(must(sessionCommands(project)[0]).run()).toBeUndefined();
});

test('the CLIs that are on, then each one’s models; the session starts with the CLI and the model in its setting', async () => {
  const clis = await must(must(sessionCommands(project)[0]).choices)();
  expect(clis.map((cli) => cli.label)).toEqual(['Claude Code', 'Codex', 'opencode']);
  const [claude, codex, opencode] = [0, 1, 2].map((at) => must(clis[at]));
  expect((await must(must(claude).choices)()).map((model) => model.label)).toEqual(['fable', 'opus', 'sonnet']);
  const codexModels = await must(must(codex).choices)();
  expect(codexModels.map((model) => model.label)).toEqual(['GPT-5', 'bare']);
  expect(await must(must(opencode).choices)()).toEqual([]);
  await must((await must(must(claude).choices)())[1]).run();
  await must(codexModels[0]).run();
  await must(opencode).run();
  expect(h.launched).toEqual([
    [{ projectId: 'p1' }, { permissions: 'ask', runtime: 'claude', model: 'opus' }],
    [{ projectId: 'p1' }, { permissions: 'ask', runtime: 'codex', codexModel: 'gpt-5' }],
    [{ projectId: 'p1' }, { permissions: 'ask', runtime: 'opencode' }],
  ]);
});

test('answers that are not lists give no choice', async () => {
  api.getHarnesses.mockResolvedValueOnce(null);
  expect(await must(must(sessionCommands(project)[0]).choices)()).toEqual([]);
  api.getCodexModels.mockResolvedValueOnce(null);
  const codex = { id: 'codex', label: 'Codex' };
  api.getHarnesses.mockResolvedValueOnce([codex]);
  const [cli] = await must(must(sessionCommands(project)[0]).choices)();
  expect(await must(must(cli).choices)()).toEqual([]);
});
