// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A CLI that shows a menu in place of its prompt ("Update now", "Do you trust
// this folder?") takes what is typed as the answer, and its state does not say
// so. The Installers tab looks at the terminal before it types an install prompt.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { InstallersState } from '../../../common/installers/state';
import { DEFAULT_SETTINGS } from '../../../common/installers/prompt';
import type { CommandPaletteController, Palette, PaletteHost } from './controller';
import { InstallersController } from './installers-controller';
import { partly } from '../../../../testing/stand-in';
import { callsOf } from '../../../../testing/must';
import type { CommandCatalog } from '../../../../shared/src/command-catalog-model';

const list: InstallersState = {
  installers: [{ id: 'd1', origin: 'default', url: 'https://github.com/obra/superpowers', description: 'Skills.', category: 'Workflow' }],
  runs: {}, settings: { ...DEFAULT_SETTINGS, confirm: false }, changedDefaults: 0, clis: ['codex'],
};
const MENU = ['  Update available! 0.172.0 -> 0.177.4', '', '› 1. Update now', '  2. Skip'];
const PROMPT = ['› Write tests for @filename', '', '  gpt-5 · ~/shop'];

/** A terminal with these rows on its screen; `›` is inverse in a menu, as Codex draws the row chosen. */
function terminal(rows: string[], inMenu = false) {
  const cell = (char: string) => ({
    getWidth: () => 1, getChars: () => char, isDim: () => false, isBold: () => char === '›', isInverse: () => inMenu && char === '›', isFgDefault: () => true, getFgColor: () => 0,
  });
  return { focus: vi.fn(), cols: 80, rows: rows.length, buffer: { active: { baseY: 0, getLine: (y: number) => ({ length: rows[y]?.length ?? 0, getCell: (x: number) => cell(rows[y]?.[x] ?? ' ') }) } } };
}

const send = vi.fn();
function setup(entry: object | null) {
  const palette = partly<Palette>({ sessionId: 's1', catalog: partly<CommandCatalog>({ cli: 'codex', target: 'agent' }), tab: 'installers', query: '', selected: 0, confirm: null, pinned: true });
  const controller = new InstallersController(partly<CommandPaletteController>({
    palette, send, host: partly<PaletteHost>({}), target: () => ({ sessionId: 's1', session: {}, entry }), state: () => 'idle', close: vi.fn(), render: vi.fn(), redraw: vi.fn(), focusTerminal: vi.fn(),
  }));
  return { controller, palette };
}
async function act(entry: object | null, action: string) {
  const { controller, palette } = setup(entry);
  await controller.open();
  await controller.act(action);
  return { controller, palette };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('api', { getInstallers: () => Promise.resolve(list), onInstallersChanged: () => () => {} });
});
afterEach(() => { vi.unstubAllGlobals(); });

test('with a menu on screen Insert asks first: what is typed would answer it', async () => {
  const { controller, palette } = await act({ terminal: terminal(MENU, true) }, 'insert');
  expect(send).not.toHaveBeenCalled();
  expect(palette.confirm).toMatchObject({ action: 'insert', question: expect.stringMatching(/does not show its prompt/) as string });
  await controller.act('confirm');
  expect(send).toHaveBeenCalledTimes(1);
});

test('with a menu on screen Run does not go, not even when it was allowed before', async () => {
  const { controller, palette } = await act({ terminal: terminal(MENU, true) }, 'run');
  expect(controller.error).toMatch(/does not show its prompt/);
  palette.confirm = { id: 'd1', action: 'run', question: 'Install?' };
  await controller.act('confirm');
  expect(send).not.toHaveBeenCalled();
});

test('with the prompt on screen both go at once', async () => {
  await act({ terminal: terminal(PROMPT) }, 'insert');
  const { controller } = await act({ terminal: terminal(PROMPT) }, 'run');
  expect(callsOf(send).map(([, , options]) => options)).toEqual([{ run: false }, { run: true }]);
  expect(controller.error).toBeNull();
});

test('a terminal that cannot be read here is not asked about', async () => {
  await act(null, 'insert');
  await act({ terminal: { focus: vi.fn() } }, 'insert');
  await act({ shadow: true, terminal: terminal(MENU, true) }, 'insert');
  expect(send).toHaveBeenCalledTimes(3);
});
