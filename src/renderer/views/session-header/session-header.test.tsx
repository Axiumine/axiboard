// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/session-header/session-header.test.tsx
import { act } from '@testing-library/react';
import { expect, test } from 'vitest';
import { setSessionContext } from '../../state/session-context';
import { showPtyTitle } from './pty-title';
import { paintSessionFacts } from './session-facts';

const line = () => {
  const node = document.createElement('div');
  node.append(document.createElement('span'), document.createElement('span'));
  return node;
};
const paint = (node: HTMLElement, session: Parameters<typeof paintSessionFacts>[2]) => act(() => paintSessionFacts(node, node.lastElementChild, session, () => 's1'));

test('after the title: the CLI, and the context while it is known; nothing for a plain terminal', () => {
  const node = line();
  paint(node, { sessionId: 's1' });
  const facts = () => node.querySelector('.session-facts');
  expect(node.children[1]).toBe(facts());
  expect(facts()?.textContent).toBe('Claude');
  act(() => setSessionContext('s1', { tokens: 71_000, window: null }));
  expect(facts()?.textContent).toBe('Claude · 71k context');
  act(() => setSessionContext('s1', { tokens: 250_000, window: 258_000 }));
  expect(node.querySelector('.session-facts-context')?.className).toBe('session-facts-context is-full');
  paint(node, { sessionId: 's1', runtime: 'codex' });
  expect(node.querySelectorAll('.session-facts')).toHaveLength(1);
  paint(node, { sessionId: 's1', type: 'terminal' });
  expect(facts()).toBeNull();
  paint(node, null);
  expect(node.children).toHaveLength(2);
  act(() => setSessionContext('s1', null));
});

test('a CLI the user added says that Axiboard only starts it, and no context', () => {
  const node = line();
  act(() => setSessionContext('s1', { tokens: 71_000, window: null }));
  paint(node, { sessionId: 's1', type: 'terminal', otherCli: { id: 'mine', name: 'Mine' } });
  expect(node.querySelector('.session-facts')?.textContent).toBe('Start only');
  expect(node.querySelector('.session-facts span')?.getAttribute('title')).toBe('Start only. Axiboard opens it in a terminal: no history, status, usage or Axiboard tools.');
  act(() => setSessionContext('s1', null));
});

test('the terminal’s title is not said when it repeats the session’s title or the CLI’s name', () => {
  const element = document.createElement('span');
  const shown = (title: string, name = 'Fix cart total rounding') => {
    showPtyTitle(element, title, name);
    return element.style.display !== 'none';
  };
  expect(['', '✳ Fix cart total rounding', '✳ Fix cart total…', '⠂ Claude Code', 'Fix cart total rounding for orders'].map((title) => shown(title))).toEqual([false, false, false, false, false]);
  expect(shown('Running the tests')).toBe(true);
  expect(shown('Running the tests', '')).toBe(true);
  expect(element.textContent).toBe('Running the tests');
});
