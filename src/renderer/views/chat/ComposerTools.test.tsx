// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/chat/ComposerTools.test.tsx
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ComposerTools } from './ComposerTools';

const page = vi.hoisted(() => ({
  commands: null as Record<string, unknown> | null,
  palette: undefined as object | null | undefined,
  improver: null as Record<string, unknown> | null,
  keys: 'Mod+K',
}));

vi.mock('../commands/CommandPalette', () => ({ commandsMain: () => page.commands, currentCommandPalette: () => page.palette }));
vi.mock('../../app/shortcuts/bindings', async () => ({ ...(await vi.importActual('../../app/shortcuts/bindings')), keysNow: () => page.keys }));
vi.mock('../prompt-improver/PromptImproverMain', () => ({ improverMain: () => page.improver }));

const session = { sessionId: 's1', runtime: 'claude' };
const commandsFns = (has: boolean) => ({
  commandCatalogTarget: () => ({ sessionId: 's1', session }),
  sessionHasCommandCatalog: () => has,
  openCommandPalette: vi.fn(async () => {}),
  closeCommandPalette: vi.fn(),
});

beforeEach(() => {
  page.commands = commandsFns(true);
  page.palette = null;
  page.keys = 'Mod+K';
  page.improver = { sessionCanImprove: () => true, openPromptImprover: vi.fn() };
});
afterEach(cleanup);

test('a click opens the commands under its button, and the next closes them', () => {
  render(<ComposerTools disabled={false} />);
  const button = screen.getByRole('button', { name: 'Commands' });
  fireEvent.click(button);
  expect(page.commands?.openCommandPalette).toHaveBeenCalledWith({ anchor: button });
  page.palette = {};
  fireEvent.click(button);
  expect(page.commands?.closeCommandPalette).toHaveBeenCalledOnce();
});

test('a button names its keys, and only its name once the user took them away', () => {
  const { rerender } = render(<ComposerTools disabled={false} />);
  expect(screen.getByRole('button', { name: 'Commands' }).title).toMatch(/^Commands \(.+K\)$/);
  page.keys = '';
  rerender(<ComposerTools disabled />);
  expect(screen.getByRole('button', { name: 'Commands' }).title).toBe('Commands');
});

test('the other button opens the Prompt Improver', () => {
  render(<ComposerTools disabled={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Improve prompt' }));
  expect(page.improver?.openPromptImprover).toHaveBeenCalledOnce();
});

test('a session with neither has no button, and so has a page without them', () => {
  page.commands = commandsFns(false);
  page.improver = { sessionCanImprove: () => false };
  const { container, rerender } = render(<ComposerTools disabled={false} />);
  expect(container.innerHTML).toBe('');
  page.commands = null;
  rerender(<ComposerTools disabled />);
  expect(container.innerHTML).toBe('');
});
