// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog before Run and Run in background: how it is answered from the
// keyboard, and what the Installers tab writes in it.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../../common/installers/prompt';
import type { InstallerRun, InstallersState } from '../../../common/installers/state';
import type { CommandPaletteController, Confirm, Palette } from './controller';
import { InstallDialog } from './InstallDialog';
import { InstallersController } from './installers-controller';
import { partly } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';
import type { CommandCatalog } from '../../../../shared/src/command-catalog-model';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function ask(action: Confirm['action']) {
  const act = vi.fn<(action: string) => void>();
  render(<InstallDialog name="superpowers" confirm={{ id: 'd1', action, question: 'It installs.', expect: 'It tells you.' }} act={act} />);
  return { act, user: userEvent.setup() };
}

test('the button that installs has the focus, and Enter answers with it', async () => {
  const { act, user } = ask('background');
  expect(screen.getByRole('dialog')).toHaveTextContent('Install superpowers in the background?What happensIt installs.What to expectIt tells you.');
  expect(screen.getByRole('button', { name: 'Run in background' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(act.mock.calls).toEqual([['confirm']]);
});

test('Enter on Cancel cancels, as Escape does', async () => {
  const { act, user } = ask('run');
  expect(screen.getByText('Install superpowers in this session?')).toBeInTheDocument();
  await user.keyboard('{Shift>}{Tab}{/Shift}{Enter}');
  expect(act.mock.calls).toEqual([['cancel']]);
  cleanup();
  const again = ask('run');
  await again.user.keyboard('{Escape}');
  expect(again.act.mock.calls).toEqual([['cancel']]);
});

/** The tab with one entry, and these runs of the others. */
async function openTab(runs: InstallersState['runs'] = {}) {
  const list: InstallersState = {
    installers: [{ id: 'd1', origin: 'default', url: 'https://github.com/obra/superpowers', description: 'Skills.', category: 'Workflow' }],
    runs,
    settings: { ...DEFAULT_SETTINGS, timeoutMin: 20 },
    changedDefaults: 0,
    clis: ['claude'],
  };
  const runInstaller = vi.fn();
  const send = vi.fn();
  vi.stubGlobal('api', { getInstallers: () => Promise.resolve(list), onInstallersChanged: () => () => {}, runInstaller });
  const palette = partly<Palette>({ sessionId: 's1', catalog: partly<CommandCatalog>({ cli: 'claude', target: 'agent' }), tab: 'installers', query: '', selected: 0, confirm: null });
  const controller = new InstallersController(partly<CommandPaletteController>({ palette, send, target: () => null, render: vi.fn(), redraw: vi.fn() }));
  await controller.open();
  return { controller, palette, runInstaller, send };
}

/** What it says to expect of a run in the background. */
async function expected(runs: InstallersState['runs']): Promise<string | undefined> {
  const { controller, palette } = await openTab(runs);
  await controller.act('background');
  return palette.confirm?.expect;
}

test('the notification comes within the time limit, which starts after an install under way', async () => {
  const run: InstallerRun = { status: 'running', cli: 'claude', folder: '/work/shop', summary: '', startedAt: 1, endedAt: null };
  const alone = await expected({ d2: { ...run, status: 'installed', endedAt: 2 } });
  expect(alone).toMatch(/^Within 20 minutes a notification tells you how it went\./);
  expect(alone).not.toContain('Another install');
  expect(await expected({ d2: run })).toContain('Another install is under way: this one waits for it to end, and its 20 minutes count from then.');
});

test('an answer to a question nobody asked does nothing, nor does an action there is not', async () => {
  const { controller, runInstaller, send } = await openTab();
  for (const asked of ['confirm', 'cancel', 'unknown']) await controller.act(asked);
  expect([callsOf(runInstaller), callsOf(send)]).toEqual([[], []]);
});
