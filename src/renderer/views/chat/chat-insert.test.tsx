// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Insert into the Chat: which sessions are in Chat mode, what the draft becomes and where the focus goes.
// Run: npx vitest run src/renderer/views/chat/chat-insert.test.tsx
import { afterEach, describe, expect, test, vi } from 'vitest';
import { openSessions, sessionMap } from '../../app/shell/state';
import { partly } from '../../../../testing/stand-in';
import { dropChatDraft, getChatDraft, setChatDraft } from './chat-drafts';
import { chatModeSource, insertIntoChat } from './chat-insert';
import { isInChatMode } from './chat-mode';

type Tab = { mode: string; project: { id: string } | undefined };
const tab = vi.hoisted((): Tab => ({ mode: 'chat', project: { id: 'p1' } }));
vi.mock('../sessions-tab/sessions-tab', () => ({ sessionsTabMode: () => tab.mode }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession: () => (tab.project ? { project: tab.project } : null) }) }));

type Entry = typeof openSessions extends Map<string, infer E> ? E : never;
const open = (entry: object) => openSessions.set('s1', partly<Entry>({ session: { sessionId: 's1' }, closed: false, ...entry }));

afterEach(() => {
  chatModeSource.holds = () => false;
  openSessions.clear();
  sessionMap().clear();
  dropChatDraft('s1');
  document.body.replaceChildren();
  tab.mode = 'chat';
  tab.project = { id: 'p1' };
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

describe('insertIntoChat', () => {
  test('leaves a session that is not in Chat mode alone', () => {
    expect(insertIntoChat('s1', '/compact ', 'command')).toBe(false);
    expect(getChatDraft('s1')).toBe('');
  });

  test('a command leads the draft, replacing one already there; other text goes after it', () => {
    chatModeSource.holds = () => true;
    setChatDraft('s1', '/model the parser');
    expect(insertIntoChat('s1', '/compact ', 'command')).toBe(true);
    expect(getChatDraft('s1')).toBe('/compact the parser');
    setChatDraft('s1', 'Before that \n');
    insertIntoChat('s1', 'Install it\nThen test', 'text');
    expect(getChatDraft('s1')).toBe('Before that\nInstall it\nThen test');
    setChatDraft('s1', '  ');
    insertIntoChat('s1', 'Install it', 'text');
    expect(getChatDraft('s1')).toBe('Install it');
  });

  test('the focus goes to the box of that session\'s chat', () => {
    chatModeSource.holds = () => true;
    document.body.innerHTML = '<div class="chat-panel" data-session-id="s2"><textarea class="chat-field" id="other"></textarea></div>'
      + '<div class="chat-panel" data-session-id="s1"><textarea class="chat-field" id="mine"></textarea></div>';
    insertIntoChat('s1', '/compact ', 'command');
    expect(document.activeElement?.id).toBe('mine');
  });
});
