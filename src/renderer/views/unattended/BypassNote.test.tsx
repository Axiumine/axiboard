// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line on a start that nothing stops: for which permissions it is there, whose they are, and what it adds for a task
// that starts from what others write.
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, expect, test } from 'vitest';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { partly } from '../../../../testing/stand-in';
import { BypassNote } from './BypassNote';

afterEach(cleanup);

type More = { agent?: AgentProfileRow; own?: Record<string, unknown>; fromOthers?: boolean };
function said(cli: string, options: Record<string, unknown>, more: More = {}): string {
  const { container } = render(createElement(BypassNote, { cli, agent: undefined, options, ...more }));
  const text = container.textContent;
  cleanup();
  return text;
}
const NO_ASKING = 'Claude starts in Bypass: it runs everything without asking.';
const OTHERS = ' Others can write what this task starts from, and nothing checks what it does.';
const FULL = { codexSandbox: 'danger-full-access' };

test.each([
  ['claude', { permissionMode: 'bypassPermissions' }, NO_ASKING],
  ['claude', { permissionMode: 'plan', dangerouslySkipPermissions: true }, NO_ASKING],
  ['codex', { ...FULL, codexApproval: 'never' }, 'Codex starts in Full Access, Never: it runs everything without asking.'],
  ['codex', { dangerouslySkipPermissions: true }, 'Codex starts in Bypass Approvals and Sandbox: it runs everything without asking.'],
  ['opencode', { dangerouslySkipPermissions: true }, 'OpenCode starts with Auto-approve Permissions: it does everything that is not denied without asking.'],
])('a %s that nothing stops is told, and more when others write what it starts from: %j', (cli, options, line) => {
  expect(said(cli, options)).toBe(line);
  expect(said(cli, options, { fromOthers: true })).toBe(line + OTHERS);
});

test('Codex with no sandbox that can still ask is told that alone: something checks what it does', () => {
  for (const codexApproval of ['', 'on-request']) expect(said('codex', { ...FULL, codexApproval }, { fromOthers: true })).toBe('Codex starts in Full Access: it runs with no sandbox.');
});

test.each([
  ['claude', { permissionMode: 'auto' }],
  ['claude', { permissionMode: null }],
  ['claude', FULL],
  ['codex', { codexSandbox: 'workspace-write', codexApproval: 'never' }],
  ['codex', { permissionMode: 'bypassPermissions' }],
  ['opencode', { permissionMode: 'bypassPermissions', ...FULL }],
  ['', { permissionMode: 'bypassPermissions', dangerouslySkipPermissions: true }],
])('nothing is said of any other: %s %j', (cli, options) => {
  expect(said(cli, options, { fromOthers: true })).toBe('');
});

test("the agent's permissions go over the folder's, and the task's own over both, as at the launch", () => {
  const agent = partly<AgentProfileRow>({ cli: 'claude', permissions: { permissionMode: 'auto' } });
  expect(said('claude', { permissionMode: 'bypassPermissions' }, { agent })).toBe('');
  expect(said('claude', { permissionMode: 'bypassPermissions' }, { agent, own: { permissionMode: 'bypassPermissions' } })).toBe(NO_ASKING);
});
