// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents of Axiboard in the Commands palette (palette-catalog.ts): beside the commands of the session's CLI, as in
// a terminal the CLI's own `@` may not know them. None for a plain terminal.
// Run: npx vitest run src/renderer/views/commands/palette-agents.test.tsx
import { expect, test } from 'vitest';
import { api, controllerWorld, ready, state } from '../../../../testing/commands-controller-kit';

controllerWorld();

const opened = async (): Promise<string[]> => {
  const controller = await ready();
  await controller.open();
  const commands = controller.palette?.catalog?.entries.map(({ command }) => command) ?? [];
  controller.close();
  return commands;
};

test('the agents the session can be asked for are in its palette', async () => {
  api.getSessionAgents.mockResolvedValue([{ slug: 'ui-designer', name: 'UI designer', role: 'draws screens', area: 'Design' }]);
  expect(await opened()).toEqual(['/compact', '/exit', '@ui-designer']);
  expect(api.getSessionAgents).toHaveBeenCalledWith('s1');
});

test('it opens without them when they cannot be read, and a plain terminal is not asked', async () => {
  api.getSessionAgents.mockRejectedValue(new Error('closed'));
  expect(await opened()).toEqual(['/compact', '/exit']);
  api.getSessionAgents.mockClear();
  state.sessions.set('s1', { sessionId: 's1', type: 'terminal' });
  expect(await opened()).toEqual(['/compact', '/exit']);
  expect(api.getSessionAgents).not.toHaveBeenCalled();
});
