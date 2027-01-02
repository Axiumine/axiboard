// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { getDraft, setDraftText } from '@/sessions/drafts';
import { ChatComposer } from '../ChatComposer';

// A message is kept while the CLI shows a menu in place of its prompt: its Enter would answer it.

const mockRequest = jest.fn<(method: string, params: string[]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({ useCapability: (method: string) => method === 'look-at-prompt', useConnection: () => 'Test Mac', request: (method: string, params: string[]) => mockRequest(method, params) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/ChatView', () => ({ CHAT_COLUMN: 760 }));
jest.mock('@/components/session/PermissionAnswer', () => ({ useAskedCard: () => null }));
jest.mock('@/agents/queries', () => ({ useSessionAgents: () => [] }));
jest.mock('@/dictation/dictation', () => ({ cursorMoved: () => {}, replaceDraft: () => {}, useDictation: () => false }));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => false }));
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../AttachmentStrip', () => ({ AttachmentStrip: () => null }));
jest.mock('../useAttachments', () => ({ useAttachments: () => ({ items: [], uploading: false }) }));
jest.mock('../CommandsButton', () => ({ useCommandsPanel: () => ({ dock: null, button: null }) }));
jest.mock('../CommandSuggestions', () => ({ CommandSuggestions: () => null }));
jest.mock('../ImproveButton', () => ({ useImproveButton: () => null }));
jest.mock('../useWriting', () => ({ useWriting: () => ({ isPhone: false, isWriting: false }) }));
jest.mock('../StateStrip', () => ({ StateStrip: () => null }));
jest.mock('../DictationButton', () => ({ DICTATION_ROOM: 0, DictationButton: () => null }));
jest.mock('../DictationStrip', () => ({ DictationStrip: () => null }));

const HELD = 'Not sent: Codex is asking something in the terminal. Answer it there first.';
const onOpenTerminal = jest.fn();
let renderer: ReturnType<typeof createRoot>;
let look: () => Promise<unknown>;

const typed = () => mockRequest.mock.calls.filter(([method]) => method === 'terminal-input').map(([, [, data]]) => data);
// The Enter comes a moment after the text.
const later = () => act(async () => void (await new Promise((done) => setTimeout(done, 150))));

beforeEach(async () => {
  look = () => Promise.resolve({ isHidden: false });
  onOpenTerminal.mockClear();
  mockRequest.mockReset().mockImplementation((method) => (method === 'look-at-prompt' ? look() : Promise.resolve(null)));
  setDraftText('h1', 'Run the tests');
  renderer = createRoot();
  await act(async () => renderer.render(<ChatComposer sessionId="h1" cli="Codex" state="idle" onOpenTerminal={onOpenTerminal} />));
});
afterEach(() => act(async () => renderer.unmount()));

describe('Send while the CLI shows a menu', () => {
  it('keeps the message and says why, with the way to the terminal; with the prompt back it goes', async () => {
    look = () => Promise.resolve({ isHidden: true });
    expect(await pressLabel(renderer, 'Send')).toBe(true);
    expect(mockRequest).toHaveBeenCalledWith('look-at-prompt', ['h1']);
    expect([typed(), getDraft('h1').text, textsOf(renderer).includes(HELD)]).toEqual([[], 'Run the tests', true]);
    expect(await pressText(renderer, 'Open terminal')).toBe(true);
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
    look = () => Promise.resolve({ isHidden: false });
    await pressLabel(renderer, 'Send');
    await later();
    expect([typed(), getDraft('h1').text, textsOf(renderer).includes(HELD)]).toEqual([['Run the tests', '\r'], '', false]);
  });

  it('takes the notice away when the message changes', async () => {
    look = () => Promise.resolve({ isHidden: true });
    await pressLabel(renderer, 'Send');
    expect(textsOf(renderer)).toContain(HELD);
    await act(async () => setDraftText('h1', 'Run the tests again'));
    expect(textsOf(renderer)).not.toContain(HELD);
  });

  it('sends nothing twice while it asks, and sends when the computer cannot say', async () => {
    let refuse!: (err: Error) => void;
    look = () => new Promise((_done, reject) => (refuse = reject));
    await pressLabel(renderer, 'Send');
    expect(await pressLabel(renderer, 'Send')).toBe(false);
    expect(typed()).toEqual([]);
    await act(async () => refuse(new Error('Not now.')));
    await later();
    expect(typed()).toEqual(['Run the tests', '\r']);
  });
});
