// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The modules src/renderer/terminal/terminal-manager.ts calls into (the grid, the shell, the plans, the files panel, the
// tiles, the palette...) as recorders, for the tests that drive the manager alone. A test file mocks each module with
// the matching factory here (vi.mock cannot be called from a helper):
//
//   vi.mock('../views/grid/grid-view', async () => (await import('../../../testing/terminal-neighbours')).gridView());
import { vi } from 'vitest';
import { callable } from './must';

/** What the neighbours were asked: [name, ...arguments]. */
export const asked: unknown[][] = [];

/** The recorded calls of `name`, each as its arguments. */
export const askedOf = (name: string): unknown[][] => asked.filter((entry) => entry[0] === name).map((entry) => entry.slice(1));

/** A function that records its calls under `name` and answers what `answer` says (a function is called with the arguments). */
export function recorder(name: string, answer?: unknown) {
  return vi.fn((...args: unknown[]) => {
    asked.push([name, ...args]);
    return typeof answer === 'function' ? callable(answer)(...args) : answer;
  });
}

/** What a test changes between runs: the grid's cards, and the answers of the key tests. */
export const state = {
  cards: new Map<string, HTMLElement>(),
  lineJump: false,
  sessionNav: false,
  commandPaletteKey: false,
  improverKey: false,
  project: undefined as unknown,
  forgot: [] as string[],
};

export function resetNeighbours(): void {
  asked.length = 0;
  state.cards = new Map();
  state.lineJump = false;
  state.sessionNav = false;
  state.commandPaletteKey = false;
  state.improverKey = false;
  state.project = undefined;
  state.forgot = [];
}

export const gridView = () => ({
  focusGridCard: recorder('focusGridCard'),
  gridCards: () => state.cards,
  handleSessionNavKey: recorder('handleSessionNavKey'),
  isLineJumpKey: () => state.lineJump,
  isSessionNavKey: () => state.sessionNav,
  showGridView: recorder('showGridView', () => document.getElementById('terminals')?.classList.add('grid-layout')),
  toggleGridView: recorder('toggleGridView'),
  wrapInGridCard: recorder('wrapInGridCard', (id: unknown) => {
    const card = document.createElement('div');
    card.className = 'grid-card';
    state.cards.set(String(id), card);
  }),
});
export const core = () => ({ setActiveSession: recorder('setActiveSession') });
export const activity = () => ({ clearNotifications: recorder('clearNotifications') });
export const plans = () => ({ hidePlanViewer: recorder('hidePlanViewer') });
export const openSession = () => ({ showTerminalHeader: recorder('showTerminalHeader', Promise.resolve()) });
export const running = () => ({ updatePtyTitle: recorder('updatePtyTitle') });
export const genui = () => ({ openGenUiDialog: recorder('openGenUiDialog') });
export const filePanel = () => ({ openFileInPanel: recorder('openFileInPanel') });
export const sessionWindow = () => ({ beginTerminalReplay: recorder('beginTerminalReplay') });
export const taskRunner = () => ({ leaveTaskLogView: recorder('leaveTaskLogView') });
export const tiles = () => ({ syncTileLayout: recorder('syncTileLayout') });
export const routing = () => ({ onSessionShown: recorder('onSessionShown') });
export const navBack = () => ({ noteScreen: recorder('noteScreen') });
export const palette = () => ({ commandsMain: () => ({ isCommandPaletteKey: () => state.commandPaletteKey }) });
export const improver = () => ({ improverMain: () => ({ isPromptImproverKey: () => state.improverKey }) });
export const helpers = () => ({
  projectHelpers: () => ({
    projectForSession: recorder('projectForSession', () => state.project),
    forgetProjectSessionState: (id: string) => {
      state.forgot.push(id);
    },
  }),
});
