// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert into the Chat: which sessions are in Chat mode, what the draft becomes and where the focus goes.
// Run: npx vitest run src/renderer/views/chat/chat-insert.test.tsx
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { openSessions, sessionMap } from '../../app/shell/state';
import { partly } from '../../../../testing/stand-in';
import { dropChatDraft, getChatDraft, setChatDraft } from './chat-drafts';
import { takeChatFocus } from './chat-focus';
import { chatModeSource, holdsChat, insertFromElsewhere, insertIntoChat } from './chat-insert';
import { isInChatMode, showChat, switchChatAndTerminal } from './chat-mode';

type Tab = { mode: string; project: { id: string } | undefined };
const tab = vi.hoisted((): Tab => ({ mode: 'chat', project: { id: 'p1' } }));
const shown = vi.hoisted(() => vi.fn());
const terminal = vi.hoisted(() => ({ shown: vi.fn(), unavailable: false }));
vi.mock('../sessions-tab/sessions-tab', () => ({
  sessionsTabMode: () => tab.mode,
  showProjectChat: shown,
  showProjectTerminal: terminal.shown,
  sessionsTabUnavailable: () => terminal.unavailable,
}));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession: () => (tab.project ? { project: tab.project } : null) }) }));

const UNFILLED = { ...chatModeSource };
type Entry = typeof openSessions extends Map<string, infer E> ? E : never;
const open = (entry: object) => openSessions.set('s1', partly<Entry>({ session: { sessionId: 's1' }, closed: false, ...entry }));

afterEach(() => {
  Object.assign(chatModeSource, UNFILLED);
  takeChatFocus('s1');
  vi.clearAllMocks();
  openSessions.clear();
  sessionMap().clear();
  dropChatDraft('s1');
  cleanup();
  tab.mode = 'chat';
  tab.project = { id: 'p1' };
  terminal.unavailable = false;
});

describe('isInChatMode', () => {
  test('an open agent session of a project whose Sessions tab is in Chat', () => {
    expect(isInChatMode('s1')).toBe(false);
    open({});
    expect(isInChatMode('s1')).toBe(true);
    tab.mode = 'terminal';
    expect(isInChatMode('s1')).toBe(false);
    tab.mode = 'chat';
    tab.project = undefined;
    expect(isInChatMode('s1')).toBe(false);
  });

  test('not a closed one, one in a window of its own, or a shell', () => {
    open({ closed: true });
    expect(isInChatMode('s1')).toBe(false);
    open({ shadow: true });
    expect(isInChatMode('s1')).toBe(false);
    open({});
    sessionMap().set('s1', { sessionId: 's1', type: 'terminal' });
    expect(isInChatMode('s1')).toBe(false);
  });
});

test("showChat shows the Chat of the session's project", () => {
  open({});
  showChat('s1');
  expect(shown).toHaveBeenCalledWith({ id: 'p1' }, 's1');
});

test('switching goes from the Chat to the terminal and back, only where both are', () => {
  switchChatAndTerminal('s1');
  open({});
  switchChatAndTerminal('s1');
  expect(terminal.shown).toHaveBeenCalledWith({ id: 'p1' }, 's1');
  expect(shown).not.toHaveBeenCalled();
  tab.mode = 'terminal';
  switchChatAndTerminal('s1');
  expect(shown).toHaveBeenCalledWith({ id: 'p1' }, 's1');
  vi.clearAllMocks();
  terminal.unavailable = true;
  switchChatAndTerminal('s1');
  expect(shown).not.toHaveBeenCalled();
  expect(terminal.shown).not.toHaveBeenCalled();
});

/** The chats of two sessions on screen, as the terminal area shows them. */
function screenWith(classes = 'sessions-chat', display = ''): void {
  cleanup();
  render(
    <div id="terminal-area" className={classes} style={{ display }}>
      <div className="chat-panel" data-session-id="s2">
        <textarea className="chat-field" id="other" />
      </div>
      <div className="chat-panel" data-session-id="s1">
        <textarea className="chat-field" id="mine" />
      </div>
    </div>,
  );
}

describe('from the terminal to the Chat, the focus goes to its box', () => {
  test('a box already drawn takes it at once', () => {
    open({});
    screenWith();
    tab.mode = 'terminal';
    switchChatAndTerminal('s1');
    expect(document.activeElement?.id).toBe('mine');
    expect(takeChatFocus('s1')).toBe(false);
  });

  test('a box not drawn yet takes it when it is', () => {
    open({});
    tab.mode = 'terminal';
    switchChatAndTerminal('s1');
    expect(takeChatFocus('s1')).toBe(true);
  });
});

describe('insertIntoChat', () => {
  test('leaves a session alone when its chat is not on screen', () => {
    for (const hidden of [[''], ['sessions-chat sessions-cards'], ['sessions-chat', 'none']] as const) {
      screenWith(...hidden);
      expect(insertIntoChat('s1', '/compact ', 'command')).toBe(false);
    }
    screenWith();
    expect(insertIntoChat('s3', '/compact ', 'command')).toBe(false);
    expect(getChatDraft('s1')).toBe('');
  });

  test('a command leads the draft, replacing one already there; other text goes after it', () => {
    screenWith();
    setChatDraft('s1', '/model the parser');
    expect(insertIntoChat('s1', '/compact ', 'command')).toBe(true);
    expect(getChatDraft('s1')).toBe('/compact the parser');
    expect(document.activeElement?.id).toBe('mine');
    setChatDraft('s1', 'Before that \n');
    insertIntoChat('s1', 'Install it\nThen test', 'text');
    expect(getChatDraft('s1')).toBe('Before that\nInstall it\nThen test');
    setChatDraft('s1', '  ');
    insertIntoChat('s1', 'Install it', 'text');
    expect(getChatDraft('s1')).toBe('Install it');
  });

  test('a path at the start of the draft is not taken for a command', () => {
    screenWith();
    setChatDraft('s1', '/etc/hosts has a wrong line');
    insertIntoChat('s1', '/review ', 'command');
    expect(getChatDraft('s1')).toBe('/review /etc/hosts has a wrong line');
  });
});

describe('insertFromElsewhere', () => {
  test('a chat on screen takes the text without moving', () => {
    screenWith();
    chatModeSource.show = vi.fn();
    expect(insertFromElsewhere('s1', 'Install it', 'text')).toBe(true);
    expect(chatModeSource.show).not.toHaveBeenCalled();
  });

  test('a session in Chat mode is brought on screen first', () => {
    chatModeSource.holds = () => true;
    chatModeSource.show = () => screenWith();
    expect(insertFromElsewhere('s1', 'Install it', 'text')).toBe(true);
    expect(getChatDraft('s1')).toBe('Install it');
    expect(document.activeElement?.id).toBe('mine');
    expect(takeChatFocus('s1')).toBe(false);
  });

  test('a chat not drawn yet keeps the text and asks for the focus', () => {
    chatModeSource.holds = () => true;
    expect(insertFromElsewhere('s1', 'Install it', 'text')).toBe(true);
    expect(getChatDraft('s1')).toBe('Install it');
    expect(takeChatFocus('s2')).toBe(false);
    expect(takeChatFocus('s1')).toBe(true);
  });

  test('what is dictated follows the draft on its line, and moves neither the page nor the focus', () => {
    screenWith();
    setChatDraft('s1', 'Fix the test. ');
    const before = document.activeElement;
    expect(insertFromElsewhere('s1', 'Then run it.', 'said')).toBe(true);
    expect(getChatDraft('s1')).toBe('Fix the test. Then run it.');
    expect(document.activeElement).toBe(before);
    setChatDraft('s1', '');
    document.body.innerHTML = '';
    expect(insertFromElsewhere('s1', 'Fix it.', 'said')).toBe(false);
    chatModeSource.holds = () => true;
    chatModeSource.show = vi.fn();
    expect(insertFromElsewhere('s1', 'Fix it.', 'said')).toBe(true);
    expect(getChatDraft('s1')).toBe('Fix it.');
    expect(chatModeSource.show).not.toHaveBeenCalled();
  });

  test('a session not shown as a Chat is a no', () => {
    expect(insertFromElsewhere('s1', 'Install it', 'text')).toBe(false);
    expect(getChatDraft('s1')).toBe('');
  });
});

describe('whether this window shows a session as a Chat', () => {
  test('its Chat is on screen, or its tab is a Chat one', () => {
    expect(holdsChat('s1')).toBe(false);
    document.body.innerHTML = '<div id="terminal-area" class="sessions-chat"><div class="chat-panel" data-session-id="s1"><textarea class="chat-field"></textarea></div></div>';
    expect(holdsChat('s1')).toBe(true);
    expect(holdsChat('s2')).toBe(false);
    document.body.innerHTML = '';
    chatModeSource.holds = (id) => id === 's1';
    expect(holdsChat('s1')).toBe(true);
  });
});
