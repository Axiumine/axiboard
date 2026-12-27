// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Installers tab's tests (installers-tab.test.tsx): a fake main process that keeps the list and tells every
// change, as installers/ipc.ts does, the palette opened on that tab, and what the tests read on it.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, vi } from 'vitest';
import type { Installer, InstallerFields } from '../src/common/installers/model';
import { DEFAULT_SETTINGS } from '../src/common/installers/prompt';
import type { InstallerRun, InstallersState } from '../src/common/installers/state';
import { CommandPaletteHooked } from '../src/renderer/views/commands/CommandPalette';
import { CommandPaletteController } from '../src/renderer/views/commands/controller';
import type { PaletteHost, Session } from '../src/renderer/views/commands/controller';

const CATALOG = {
  cli: 'claude',
  target: 'agent',
  version: { session: '2.1.0' },
  docs: { origin: 'bundled' },
  notes: ['A note about the commands.'],
  entries: [
    { id: 'claude:slash:compact', cli: 'claude', kind: 'slash', command: '/compact', name: 'compact', description: 'Summarize', source: 'official-docs' },
    { id: 'claude:shortcut:ctrl-r', cli: 'claude', kind: 'shortcut', command: 'Ctrl+R', name: 'Ctrl+R', description: 'Search history', source: 'official-docs' },
  ],
};
export const POWERS: Installer = { id: 'd1', origin: 'default', url: 'https://github.com/obra/superpowers', description: 'Skills for agents.\nMany of them.', category: 'Workflow' };
export const DESIGN: Installer = { id: 'd2', origin: 'changed', url: 'https://github.com/pbakaus/impeccable', description: 'Design commands.', category: 'Design' };
export const MINE: Installer = { id: 'm1', origin: 'own', url: 'https://example.com/tool', description: 'My tool.', category: 'Workflow' };
export const RUN: InstallerRun = { status: 'running', cli: 'claude', folder: '/work/shop', summary: '', startedAt: Date.UTC(2026, 11, 16, 12, 5), endedAt: null };

export let state: InstallersState;
export let sent: [string, string][];
let listeners: Set<(state: InstallersState) => void>;
export let controller: CommandPaletteController;
let session: Session & { projectPath?: string };
export const attention = new Set<string>();
export const busy = new Map<string, boolean>();
export const focused = vi.fn();

/** The session in front, for the tests that open the tab on another one. */
export function setSession(next: typeof session): void {
  session = next;
}

export const tell = (changes: Partial<InstallersState>): void => {
  state = { ...state, ...changes };
  for (const listener of listeners) listener(state);
};
const put = (entry: Installer): void => {
  const known = state.installers.some(({ id }) => id === entry.id);
  tell({ installers: known ? state.installers.map((old) => (old.id === entry.id ? entry : old)) : [...state.installers, entry] });
};
export const api = {
  getCommandCatalogClis: () => Promise.resolve(['claude', 'codex']),
  getCommandCatalog: vi.fn((_id: string, { cli, runtime }: { cli?: string; runtime: string }) => Promise.resolve(runtime === 'terminal' ? { ...CATALOG, cli: cli ?? 'claude', target: 'terminal' } : CATALOG)),
  sendInput: (id: string, text: string) => {
    sent.push([id, text]);
  },
  writeClipboard: vi.fn(() => Promise.resolve()),
  openExternal: vi.fn(),
  openCommandsWindow: vi.fn(),
  getInstallers: vi.fn(() => Promise.resolve(state)),
  saveInstaller: vi.fn((id: string | null, fields: InstallerFields) => {
    if (fields.url === '') return Promise.resolve({ ok: false, error: 'Write the link of the tool.' });
    put({ id: id ?? 'm9', origin: 'own', ...fields });
    return Promise.resolve({ ok: true, id: id ?? 'm9' });
  }),
  deleteInstaller: vi.fn((id: string) => {
    tell({ installers: state.installers.filter((entry) => entry.id !== id) });
    return Promise.resolve({ ok: true });
  }),
  runInstaller: vi.fn((id: string): Promise<{ ok: boolean; error?: string }> => {
    tell({ runs: { [id]: { ...RUN, status: 'waiting' } } });
    return Promise.resolve({ ok: true });
  }),
  cancelInstaller: vi.fn((id: string) => {
    tell({ runs: { [id]: { ...RUN, status: 'cancelled', endedAt: RUN.startedAt } } });
    return Promise.resolve({ ok: true });
  }),
  onInstallersChanged: (listener: (state: InstallersState) => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

const host: PaletteHost = {
  inWindow: false,
  isMac: () => false,
  activeSessionId: () => 's1',
  openSessions: () => new Map([['s1', { session, terminal: { focus: focused } }]]),
  sessionMap: () => new Map(),
  attention: () => attention,
  busy: () => busy,
};

/** The fake main process anew before each test, and the page cleared after it. */
export function installersWorld(): void {
  beforeEach(() => {
    state = { installers: [POWERS, DESIGN, MINE], runs: {}, settings: { ...DEFAULT_SETTINGS }, changedDefaults: 1, clis: ['claude', 'codex'] };
    sent = [];
    listeners = new Set();
    session = { sessionId: 's1', runtime: 'claude', projectPath: '/work/shop' };
    attention.clear();
    busy.clear();
    vi.clearAllMocks();
    localStorage.clear();
    vi.stubGlobal('api', api);
  });
  afterEach(() => {
    cleanup();
    controller.installers.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}

export async function openTab({ with: changes = {} }: { with?: Partial<PaletteHost> } = {}): Promise<ReturnType<typeof userEvent.setup>> {
  const user = userEvent.setup();
  controller = new CommandPaletteController({ ...host, ...changes });
  await controller.loadClis();
  render(<CommandPaletteHooked controller={controller} />);
  await act(() => controller.open());
  await user.click(screen.getByRole('tab', { name: 'Installers' }));
  return user;
}
export const rows = () => screen.queryAllByRole('option').map((row) => row.querySelector('.cmdp-cmd')?.textContent);
const inside = (selector: string) => within(document.querySelector<HTMLElement>(selector) ?? document.createElement('div'));
export const details = () => inside('.cmdp-details');
export const confirm = (name: string) => inside('.cmdp-confirm').getByRole('button', { name });
export const dialog = () => document.querySelector('.cmdp-ask');
export const answer = (name: string) => inside('.cmdp-ask').getByRole('button', { name });
/** What was typed in the session first, and where. */
export const typed = () => ({ session: sent.at(0)?.[0], text: sent.at(0)?.[1] ?? '' });
export const button = (name: string | RegExp) => details().getByRole('button', { name });
export const pick = (user: ReturnType<typeof userEvent.setup>, name: string) => user.click(screen.getByRole('option', { name: (text) => text.startsWith(name) }));
export const PROMPT_START = 'Install superpowers for the coding agent of this session (Claude Code).\x1b[13;2u\x1b[13;2uLink: https://github.com/obra/superpowers';

export const field = (name: string) => screen.getByRole<HTMLInputElement>(name === 'Category' ? 'combobox' : 'textbox', { name });
