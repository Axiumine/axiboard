// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert of the Commands palette for a session in Chat mode: into the chat's box and not into its hidden terminal,
// from the palette of the main window and from the one in a window of its own. Run stays as it was.
// Run: npx vitest run src/renderer/views/commands/chat-insert.test.tsx
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CommandCatalog } from '../../../../shared/src/command-catalog-model';
import type { InstallersState } from '../../../common/installers/state';
import { DEFAULT_SETTINGS } from '../../../common/installers/prompt';
import { partly } from '../../../../testing/stand-in';
import { dropChatDraft, getChatDraft } from '../chat/chat-drafts';
import { chatModeSource } from '../chat/chat-insert';
import { getAsking } from '../chat/prompt-waiting';
import type { ChatInsertKind } from '../chat/chat-insert';
import { setupCommandsMain } from './CommandPalette';
import { CommandPaletteController } from './controller';
import type { PaletteHost } from './controller';

type Request = { id: number; sessionId: string; text: string; kind: ChatInsertKind };

const catalog = partly<CommandCatalog>({
  cli: 'claude',
  target: 'agent',
  entries: [{ id: 'claude:slash:compact', cli: 'claude', kind: 'slash', command: '/compact', name: 'compact', description: 'Compact', source: 'official-docs' }],
});
const installers: InstallersState = {
  settings: DEFAULT_SETTINGS,
  runs: {},
  changedDefaults: 0,
  clis: ['claude'],
  installers: [{ id: 'i1', url: 'https://example.com/tool', description: 'A tool', category: 'tool', origin: 'own' }],
};

let asked: (request: Request) => void;
const api = {
  sendInput: vi.fn<(sessionId: string, data: string) => void>(),
  claimPrompt: vi.fn<() => Promise<{ waiting: { text: string; canDrop: boolean } | null }>>(() => Promise.resolve({ waiting: null })),
  getCommandCatalog: vi.fn(() => Promise.resolve(catalog)),
  getInstallers: vi.fn(() => Promise.resolve(installers)),
  onInstallersChanged: () => () => {},
  onChatInsertRequest: vi.fn((listener: (request: Request) => void) => {
    asked = listener;
    return () => {};
  }),
  answerChatInsert: vi.fn(() => Promise.resolve()),
};

beforeEach(() => {
  Object.defineProperty(window, 'api', { value: api, configurable: true, writable: true });
  chatModeSource.holds = (sessionId) => sessionId === 's1';
});
afterEach(() => {
  cleanup();
  chatModeSource.holds = () => false;
  dropChatDraft('s1');
  vi.useRealTimers();
  vi.clearAllMocks();
});

const terminalFocus = vi.fn();
type Chat = NonNullable<PaletteHost['chatInsert']>;

/** A palette open on session s1, which waits for an answer. */
async function palette(chatInsert: Chat, inWindow = false) {
  const controller = new CommandPaletteController({
    inWindow,
    chatInsert,
    isMac: () => true,
    activeSessionId: () => 's1',
    openSessions: () => new Map([['s1', { session: { sessionId: 's1' }, terminal: { focus: terminalFocus } }]]),
    sessionMap: () => new Map(),
    attention: () => new Set(['s1']),
    busy: () => new Map(),
  });
  controller.clis = ['claude'];
  await controller.open();
  return controller;
}

describe('a command', () => {
  test("Insert goes to the chat without asking about the terminal's question, and the palette closes", async () => {
    const chat = vi.fn<Chat>(() => true);
    const controller = await palette(chat);
    await controller.act('insert');
    expect(chat).toHaveBeenCalledWith('s1', '/compact ', 'command');
    expect(api.sendInput).not.toHaveBeenCalled();
    expect(terminalFocus).not.toHaveBeenCalled();
    expect(controller.palette).toBeNull();
  });

  test('Insert from a window of its own stays open once the main window took it', async () => {
    const controller = await palette(() => Promise.resolve(true), true);
    await controller.act('insert');
    expect(api.sendInput).not.toHaveBeenCalled();
    expect(controller.palette?.confirm).toBeNull();
  });

  test('a session out of Chat mode is asked about and typed into as before', async () => {
    const controller = await palette(() => Promise.resolve(false));
    await controller.act('insert');
    expect(controller.palette?.confirm).toMatchObject({ action: 'insert' });
    await controller.act('confirm');
    expect(api.sendInput).toHaveBeenCalledWith('s1', '/compact ');
    expect(terminalFocus).toHaveBeenCalled();
  });
});

test('Run in a Chat types once the prompt may be written, and not when the user says not now', async () => {
  const controller = await palette(() => false);
  vi.useFakeTimers();
  controller.send('s1', '/compact', { run: true });
  await act(async () => {});
  act(() => {
    vi.advanceTimersByTime(80);
  });
  expect(api.sendInput.mock.calls).toEqual([
    ['s1', '/compact'],
    ['s1', '\r'],
  ]);
  api.sendInput.mockClear();
  api.claimPrompt.mockResolvedValueOnce({ waiting: { text: 'the review', canDrop: false } });
  controller.send('s1', '/compact', { run: true });
  await act(async () => {});
  expect(getAsking('s1')?.text).toBe('the review');
  await act(() => {
    getAsking('s1')?.answer('no');
    return Promise.resolve();
  });
  expect(api.sendInput).not.toHaveBeenCalled();
});

test('Run from a window of its own, which shows no prompt, asks in a dialog first', async () => {
  const controller = await palette(() => false, true);
  api.claimPrompt.mockResolvedValueOnce({ waiting: { text: 'the review', canDrop: false } });
  controller.send('s1', '/compact', { run: true });
  await act(async () => {});
  expect(document.body.textContent).toContain('not sent: “the review”');
  await act(() => {
    screen.getByRole('button', { name: 'Cancel' }).click();
    return Promise.resolve();
  });
  expect(api.sendInput).not.toHaveBeenCalled();
});

describe('an installer', () => {
  async function onInstallers(chatInsert: Chat, inWindow = false) {
    const controller = await palette(chatInsert, inWindow);
    controller.pickTab('installers');
    await act(async () => {});
    return controller;
  }

  test('Insert writes its prompt in the chat, as it is read', async () => {
    const chat = vi.fn<Chat>(() => true);
    const controller = await onInstallers(chat);
    await controller.act('insert');
    expect(chat).toHaveBeenCalledWith('s1', expect.stringContaining('https://example.com/tool') as string, 'text');
    expect(api.sendInput).not.toHaveBeenCalled();
    expect(controller.palette).toBeNull();
  });

  test('in a window of its own the palette stays', async () => {
    const controller = await onInstallers(() => Promise.resolve(true), true);
    await controller.act('insert');
    expect(api.sendInput).not.toHaveBeenCalled();
    expect(controller.palette).not.toBeNull();
  });
});

test('the main window takes what the window of its own asks for, and says whether it did', () => {
  render(
    <div id="terminal-area" className="sessions-chat">
      <div className="chat-panel" data-session-id="s1">
        <textarea className="chat-field" />
      </div>
    </div>,
  );
  const main = setupCommandsMain();
  asked({ id: 4, sessionId: 's1', text: '/compact ', kind: 'command' });
  expect(getChatDraft('s1')).toBe('/compact ');
  expect(api.answerChatInsert).toHaveBeenLastCalledWith(4, true);
  asked({ id: 5, sessionId: 's2', text: '/compact ', kind: 'command' });
  expect(api.answerChatInsert).toHaveBeenLastCalledWith(5, false);
  main.dispose();
});
