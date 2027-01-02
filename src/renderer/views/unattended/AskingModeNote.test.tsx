// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on work with nobody at the computer: for which modes it is there, and whose mode it is.
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test } from 'vitest';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { partly } from '../../../../testing/stand-in';
import { AskingModeNote } from './AskingModeNote';

afterEach(cleanup);

const agentWith = (permissions: AgentProfileRow['permissions'], cli: AgentProfileRow['cli'] = 'claude') => partly<AgentProfileRow>({ cli, permissions });
function said(options: Record<string, unknown>, more: { cli?: string; agent?: AgentProfileRow; own?: Record<string, unknown> } = {}): string {
  const { container } = render(createElement(AskingModeNote, { cli: 'claude', agent: undefined, options, hint: 'Choose another.', ...more }));
  const text = container.textContent;
  cleanup();
  return text;
}
const waits = (label: string, hint: string) => `Claude asks for permission here (${label}). With nobody at the computer, the session waits for you. ${hint}`;
const AGENTS = "Choose another mode in the agent's permissions.";

test.each([
  ['default', 'Manual'],
  ['acceptEdits', 'Accept Edits'],
  ['plan', 'Plan Mode'],
])('a mode that asks is named, with where to change it: %s', (permissionMode, label) => {
  expect(said({ permissionMode })).toBe(waits(label, 'Choose another.'));
});

test.each([[{ permissionMode: 'auto' }], [{ permissionMode: 'bypassPermissions' }], [{ permissionMode: 'dontAsk' }], [{ permissionMode: null }], [{}], [{ permissionMode: 'default', dangerouslySkipPermissions: true }]])('nothing is said of a mode that does not stop, or that is not known: %j', (options) => {
  expect(said(options)).toBe('');
});

test('nothing is said of another CLI', () => {
  expect(said({ permissionMode: 'default' }, { cli: 'codex' })).toBe('');
});

test("the agent's mode goes over the folder's, and is changed in the agent", () => {
  expect(said({ permissionMode: 'auto' }, { agent: agentWith({ permissionMode: 'default' }) })).toBe(waits('Manual', AGENTS));
  expect(said({ permissionMode: 'default' }, { agent: agentWith({ permissionMode: 'auto' }) })).toBe('');
  expect(said({ dangerouslySkipPermissions: true }, { agent: agentWith({ permissionMode: 'plan' }) })).toBe(waits('Plan Mode', AGENTS));
});

test("an agent that says nothing of it keeps the folder's", () => {
  expect(said({ permissionMode: 'acceptEdits' }, { agent: agentWith({}) })).toBe(waits('Accept Edits', 'Choose another.'));
  expect(said({ permissionMode: 'default' }, { agent: agentWith({ dangerouslySkipPermissions: true }) })).toBe('');
});

test("a mode the task chose of its own goes over the agent's, as at the launch", () => {
  const agent = agentWith({ permissionMode: 'default' });
  const own = { permissionMode: 'plan' };
  expect(said({ ...own }, { agent, own })).toBe(waits('Plan Mode', 'Choose another.'));
  expect(said({ permissionMode: 'auto' }, { agent, own: { permissionMode: 'auto' } })).toBe('');
  expect(said({ model: 'x' }, { agent, own: { model: 'x' } })).toBe(waits('Manual', AGENTS));
});
