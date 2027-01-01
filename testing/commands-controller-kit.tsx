// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Commands palette's controller (controller.coverage-a.test.tsx) work on: a catalog, the host
// of a Claude session in front, and the main process's answers.
import { afterEach, beforeEach, vi } from 'vitest';
import type { CommandCatalog, CommandDoc } from '../shared/src/command-catalog-model';
import { CommandPaletteController } from '../src/renderer/views/commands/controller';
import type { PaletteHost, Session, TerminalEntry } from '../src/renderer/views/commands/controller';

const entry = (over: Partial<CommandDoc> & { name: string }): CommandDoc => ({
  id: `claude:slash:${over.name}`,
  cli: 'claude',
  kind: 'slash',
  command: `/${over.name}`,
  description: over.name,
  source: 'official-docs',
  ...over,
});
export const CATALOG: CommandCatalog = {
  cli: 'claude',
  target: 'agent',
  version: {},
  docs: { origin: 'bundled' },
  entries: [entry({ name: 'compact' }), entry({ name: 'exit' })],
};

type Api = {
  getCommandCatalogClis: ReturnType<typeof vi.fn>;
  getCommandCatalog: ReturnType<typeof vi.fn>;
  getSessionAgents: ReturnType<typeof vi.fn>;
  openCommandsWindow: ReturnType<typeof vi.fn>;
};
export let api: Api & { platform: string };
export let state: { active: string | null; open: Map<string, TerminalEntry>; sessions: Map<string, Session>; mac: boolean; inWindow: boolean };

export const host = (): PaletteHost => ({
  inWindow: state.inWindow,
  isMac: () => state.mac,
  activeSessionId: () => state.active,
  openSessions: () => state.open,
  sessionMap: () => state.sessions,
  attention: () => new Set(),
  busy: () => new Map(),
});
export const make = () => new CommandPaletteController(host());
/** The platform of the host and of the page's shortcuts (window.api.platform) change together. */
export const setMac = (mac: boolean): void => {
  state.mac = mac;
  api.platform = mac ? 'darwin' : 'linux';
};
/** A controller whose session in front is a Claude one, with the CLIs known. */
export async function ready() {
  const controller = make();
  await controller.loadClis();
  return controller;
}

/** The session in front and the fake main process anew before each test, and the page cleared after it. */
export function controllerWorld(): void {
  beforeEach(() => {
    state = { active: 's1', open: new Map(), sessions: new Map([['s1', { sessionId: 's1', runtime: 'claude' }]]), mac: false, inWindow: false };
    api = {
      getCommandCatalogClis: vi.fn().mockResolvedValue(['claude', 'codex']),
      getCommandCatalog: vi.fn().mockResolvedValue(CATALOG),
      getSessionAgents: vi.fn().mockResolvedValue([]),
      openCommandsWindow: vi.fn(),
      platform: 'linux',
    };
    Object.assign(window, { api: api });
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    Reflect.deleteProperty(window, 'api');
  });
}
