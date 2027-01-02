// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of ChatPanel share: the entries of a small transcript and the fake window.api that reads it.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import type { chatEventHub } from './chat-test-events';

/** The number of the last entry made, which gives each one its own uuid. */
export const ids = { last: 0 };
export const message = (type: 'user' | 'assistant', content: unknown[], time = '2026-12-07T10:00:00Z') => ({ type, uuid: `u${++ids.last}`, timestamp: time, message: { content } });
export const text = (value: string) => ({ type: 'text', text: value });
export const call = (id: string, name: string, input: unknown) => ({ type: 'tool_use', id, name, input });
export const result = (id: string, content: string, is_error = false) => ({ type: 'tool_result', tool_use_id: id, content, is_error });

export const GEN_UI = 'root = Card([CardHeader("Plan")])';
const TRANSCRIPT = [
  message('user', [text('Fix the bug in src/app.ts')]),
  message('assistant', [{ type: 'thinking', thinking: 'Let me look.' }, text('I will check `src/app.ts` first.\n\n```js\nconst a = 1;\n```')]),
  message('assistant', [call('t1', 'Read', { file_path: '/work/src/app.ts' })]),
  message('user', [result('t1', 'line one\nline two')]),
  message('assistant', [call('t2', 'Edit', { file_path: '/work/src/app.ts', old_string: 'a = 1', new_string: 'a = 2' })]),
  message('user', [result('t2', 'ok')]),
  message('assistant', [call('t3', 'Bash', { command: 'npm test' })]),
  message('user', [result('t3', 'all green')]),
  message('user', [text('<command-name>/compact</command-name><command-args></command-args>')]),
  message('user', [text('This session is being continued from a previous conversation that ran out of context.\nSummary:\nWe fixed things.')]),
  message('assistant', [call('p1', 'ExitPlanMode', { plan: '# Ship it\n\nStep one', planFilePath: '/Users/someone/.claude/plans/ship.md' })]),
  message('user', [result('p1', 'User has approved your plan')]),
  message('assistant', [call('g1', 'mcp__axiboard__show_ui', { title: 'Release plan', ui: GEN_UI })]),
  message('user', [result('g1', 'Shown to the user in Axiboard: axiboard-ui://aB3dE6gH9j (Release plan)')]),
];

export type Api = Record<
  | 'readSessionEnd'
  | 'readSessionPlace'
  | 'readSessionEntries'
  | 'readSessionBefore'
  | 'onProjectsChanged'
  | 'onCliBusyState'
  | 'onTerminalNotification'
  | 'onProcessExited'
  | 'onSessionDetected'
  | 'sendInput'
  | 'claimPrompt'
  | 'getSetting'
  | 'onGlobalSettingsChanged'
  | 'writeClipboard'
  | 'openExternal'
  | 'resolveTerminalFiles'
  | 'getAskedPermission',
  Mock
>;

/** A window.api whose first read answers the transcript above. */
export function fakeApi(on: ReturnType<typeof chatEventHub>['on']): Api {
  return {
    readSessionEnd: vi.fn(() => Promise.resolve({ entries: TRANSCRIPT, cursor: 100 })),
    readSessionPlace: vi.fn(() => Promise.resolve({ before: 0, earlier: 0 })),
    readSessionEntries: vi.fn(() => Promise.resolve({ entries: [], cursor: 100 })),
    readSessionBefore: vi.fn(() => Promise.resolve({ entries: [], earlier: 0 })),
    onProjectsChanged: on('projects'),
    onCliBusyState: on('busy'),
    onTerminalNotification: on('notice'),
    onProcessExited: on('exit'),
    onSessionDetected: on('detected'),
    sendInput: vi.fn(),
    claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })),
    getAskedPermission: vi.fn(() => Promise.resolve(null)),
    getSetting: vi.fn(() => Promise.resolve(null)),
    onGlobalSettingsChanged: vi.fn(), // the composer reads a switch
    writeClipboard: vi.fn(() => Promise.resolve()),
    openExternal: vi.fn(() => Promise.resolve()),
    resolveTerminalFiles: vi.fn(() => Promise.resolve([{ filePath: '/work/src/app.ts', line: 12 }])),
  };
}
