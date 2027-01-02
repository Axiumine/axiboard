// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { CommandSuggestions } from '../CommandSuggestions';

// The list over the chat's field for a command being typed: all there is to pick, and a tap that leaves the keyboard open.

const mockNames = ['clear', 'compact', 'review', 'init', 'memory', 'model', 'resume'];

jest.mock('@/agents/queries', () => ({ useSessionAgents: () => [] }));
jest.mock('@/catalog/queries', () => ({
  hasCommandCatalog: () => true,
  useCommandCatalogClis: () => ['claude'],
  useCommandCatalog: () => ({ data: { target: 'agent', entries: mockNames.map((name) => ({ id: name, cli: 'claude', kind: 'slash', command: `/${name}`, name, description: name })) } }),
}));

const onPick = jest.fn<(text: string) => void>();
let root: ReturnType<typeof createRoot>;
async function typed(text: string) {
  root = createRoot();
  await act(async () => root.render(<CommandSuggestions sessionId="s1" session={{ runtime: 'claude' } as never} text={text} onPick={onPick} />));
}
const withRole = (role: string) => root.container.queryAll((node) => node.props.accessibilityRole === role && typeof node.type === 'string');
const commands = () => withRole('menuitem').map((node) => String(node.props.accessibilityLabel).split('.')[0]);

afterEach(() => act(async () => root.unmount()));

it('lists every command while only the slash is there', async () => {
  await typed('/');
  expect(commands()).toEqual(mockNames.map((name) => `/${name}`));
});

it('lists the ones that complete it, and a tap picks with the keyboard still open', async () => {
  await typed('/re');
  expect(commands()).toEqual(['/review', '/resume']);
  expect(withRole('menu')[0].props.keyboardShouldPersistTaps).toBe('handled');
  await act(async () => withRole('menuitem')[1].props.onClick({ stopPropagation: () => {} }));
  expect(onPick).toHaveBeenCalledWith('/resume ');
});
