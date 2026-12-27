// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…": what the window shows, what Start writes and launches, and what stops it.
// The dialog, its settings form and the prompt are the real ones.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const launchNewSession = vi.hoisted(() => vi.fn<(place: unknown, options: Record<string, unknown>) => void>());
vi.mock('../../app/shell/open-session', () => ({ launchNewSession, openSession: vi.fn(), launchOf: vi.fn() }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));
vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget: vi.fn() }));

import { DEFAULT_INSTRUCTIONS } from '../../../common/handoff-prompt';
import type { HandoffPlan } from '../../../common/ipc/handoff-answers';
import { alertOnTarget } from '../../ui/overlay-target';
import { claudeAccounts } from '../../state/claude-accounts';
import type { ClaudeAccount } from '../../state/claude-accounts';
import { showContinueDialog } from './dialogs';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';

const plan: HandoffPlan = {
  title: 'Fix parser',
  cli: 'claude',
  projectPath: '/demo/shop',
  projectId: 'p1',
  trackId: 't1',
  running: false,
  head: "Continue the work of an earlier session in this folder, titled 'Fix parser'.",
};
const harnesses = [
  { id: 'claude', label: 'Claude Code', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: true },
  { id: 'off', label: 'Off', enabled: false },
];
const api = { planHandoff: vi.fn(), writeHandoff: vi.fn(), getEffectiveSettings: vi.fn(), getHarnesses: vi.fn() };
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve)));

const found = (selector: string): HTMLElement => must(document.querySelector<HTMLElement>(selector));
const dialog = (): Element | null => document.querySelector('.continue-dialog');
const notes = (): string => found('.continue-notes').textContent;
const agent = () => must(document.querySelector<HTMLSelectElement>('select[aria-label="Agent"]'));
const instructions = () => must(document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Instructions"]'));

async function open(): Promise<void> {
  await act(() => showContinueDialog('old'));
}

/** Types or picks `value` as the user does: React hears it through the control's own setter. */
async function set(control: HTMLSelectElement | HTMLTextAreaElement, value: string): Promise<void> {
  const prototype = control.localName === 'select' ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
  await act(() => {
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value);
    control.dispatchEvent(new Event(control.localName === 'select' ? 'change' : 'input', { bubbles: true }));
    return Promise.resolve();
  });
}

async function press(selector: string): Promise<void> {
  await act(() => {
    found(selector).click();
    return Promise.resolve();
  });
  await settle();
}

async function key(name: string, init: KeyboardEventInit = {}): Promise<void> {
  await act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...init }));
    return Promise.resolve();
  });
  await settle();
}

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.clearAllMocks();
  api.planHandoff.mockResolvedValue(plan);
  api.writeHandoff.mockResolvedValue({ path: '/demo/data/handoffs/old.md' });
  api.getEffectiveSettings.mockResolvedValue({ worktree: true, worktreeName: 'wt' });
  api.getHarnesses.mockResolvedValue(harnesses);
  window.api = partly<typeof window.api>(api);
});

afterEach(async () => {
  if (dialog()) await key('Escape');
  claudeAccounts.set([]);
  Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

describe('what the window shows', () => {
  test("the old session's CLI among those switched on, the fixed part, the instructions, and no worktree", async () => {
    await open();
    expect(api.planHandoff).toHaveBeenCalledWith('old');
    expect(found('h3').textContent).toBe('Continue session — Fix parser');
    expect([...agent().options].map((option) => option.value)).toEqual(['claude', 'codex', 'opencode']);
    expect(agent().value).toBe('claude');
    expect(found('.continue-head').textContent).toBe(plan.head);
    expect(instructions().value).toBe(DEFAULT_INSTRUCTIONS);
    expect(instructions().maxLength).toBe(4000);
    expect(document.querySelector('[data-config-field="model"]')).not.toBeNull();
    expect(document.querySelector('[data-config-field^="worktree"]')).toBeNull();
    expect(notes()).toContain('A copy of the messages is saved on this computer');
    expect(notes()).not.toContain('is sent to');
    expect(notes()).not.toContain('still running');
  });

  test('the keyboard is in the window, not on what opened it, where Enter would open another one', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    await open();
    expect(document.activeElement).toBe(agent());
    opener.remove();
  });

  test('the CLI asked for is picked when the window opens', async () => {
    await act(() => showContinueDialog('old', 'codex'));
    expect(agent().value).toBe('codex');
    expect(notes()).toContain('What it reads is sent to OpenAI.');
  });

  test('another CLI says who gets what it reads, has its own settings, and keeps the instructions', async () => {
    await open();
    await set(instructions(), 'Only the tests.');
    await set(agent(), 'codex');
    expect(notes()).toContain('What it reads is sent to OpenAI.');
    expect(document.querySelector('[data-config-field="codexModel"]')).not.toBeNull();
    expect(instructions().value).toBe('Only the tests.');
    await set(agent(), 'claude');
    expect(notes()).not.toContain('is sent to');
  });

  test('a CLI with no known provider is named itself, and the first one stands in for an old CLI switched off', async () => {
    api.getHarnesses.mockResolvedValue([{ id: 'other', label: 'Other', enabled: true }]);
    await open();
    expect(agent().value).toBe('other');
    expect(notes()).toContain('What it reads is sent to other.');
  });

  test('OpenCode always says it, and a running old session is warned about', async () => {
    api.planHandoff.mockResolvedValue({ ...plan, cli: 'opencode', running: true });
    await open();
    expect(notes()).toContain('sent to the provider of the OpenCode model.');
    expect(notes()).toContain('The old session is still running in this folder.');
  });

  test('the Claude account can be picked, for when a quota is used up', async () => {
    claudeAccounts.set([partly<ClaudeAccount>({ id: 'a', label: '~/.claude' }), partly<ClaudeAccount>({ id: 'b', label: '~/.claude-work' })]);
    await open();
    expect(document.body.textContent).toContain('~/.claude-work');
  });

  test.each([
    ['cannot be read', () => api.getHarnesses.mockRejectedValue(new Error('closed'))],
    ['has none switched on', () => api.getHarnesses.mockResolvedValue([])],
  ])("a list of CLIs that %s leaves the old session's own", async (_case, arrange) => {
    arrange();
    await open();
    expect([...agent().options].map((option) => option.value)).toEqual(['claude']);
  });

  test('a session that cannot be continued says why, with no window', async () => {
    api.planHandoff.mockResolvedValue({ error: 'This session has no conversation yet.' });
    await open();
    expect(alertOnTarget).toHaveBeenCalledWith('This session has no conversation yet.');
    expect(dialog()).toBeNull();
  });
});

describe('Start', () => {
  test('writes the copy, then starts in the old folder with a one-line prompt and the old session to read', async () => {
    await open();
    await set(instructions(), 'Then say "done".\nAnd stop.');
    await press('.new-session-start-btn');
    expect(api.writeHandoff).toHaveBeenCalledWith('old');
    expect(dialog()).toBeNull();
    const [place, options] = must(launchNewSession.mock.calls[0]);
    expect(place).toEqual({ projectPath: '/demo/shop', projectId: 'p1', trackId: 't1' });
    expect(options).toMatchObject({ runtime: 'claude', continueFrom: 'old', initialPrompt: `${plan.head} Then say 'done'. And stop.` });
    expect(Object.keys(options)).not.toContain('worktree');
    expect(Object.keys(options)).not.toContain('worktreeName');
  });

  test('Ctrl+Enter starts in the CLI picked; Enter alone does not', async () => {
    await open();
    await set(agent(), 'codex');
    await key('Enter');
    expect(api.writeHandoff).not.toHaveBeenCalled();
    await key('Enter', { ctrlKey: true });
    expect(must(launchNewSession.mock.calls[0])[1]).toMatchObject({ runtime: 'codex' });
  });

  test.each([
    ['main refuses', () => api.writeHandoff.mockResolvedValue({ error: 'The conversation was not saved: disk full' }), 'The conversation was not saved: disk full'],
    ['the request fails', () => api.writeHandoff.mockRejectedValue(new Error('closed')), 'closed'],
  ])('when %s to write the copy, the window says so and nothing starts', async (_case, arrange, message) => {
    arrange();
    await open();
    await press('.new-session-start-btn');
    expect(found('.session-config-error').textContent).toBe(message);
    expect(launchNewSession).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  test('pressed twice it starts once, and Cancel while the copy is written starts nothing', async () => {
    let answer: (value: { path: string }) => void = () => {};
    api.writeHandoff.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await open();
    await press('.new-session-start-btn');
    await press('.new-session-start-btn');
    expect(api.writeHandoff).toHaveBeenCalledTimes(1);
    await press('.new-session-cancel-btn');
    await act(() => {
      answer({ path: '/demo/old.md' });
      return Promise.resolve();
    });
    expect(dialog()).toBeNull();
    expect(launchNewSession).not.toHaveBeenCalled();
  });

  test('Cancel writes nothing', async () => {
    await open();
    await press('.new-session-cancel-btn');
    expect(api.writeHandoff).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });
});
