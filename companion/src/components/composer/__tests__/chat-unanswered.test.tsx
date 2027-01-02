// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import { pressLabel } from '@/activity/testing/press';
import { TimeoutError } from '@/remote/client';
import { getDraft, setDraftText } from '@/sessions/drafts';
import { ChatComposer } from '../ChatComposer';

// A message whose answer does not come, in the chat: the computer may have it, so Send does not type it again.

const mockRequest = jest.fn<(method: string, params: string[]) => Promise<unknown>>();
jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => 'Test Mac', request: (method: string, params: string[]) => mockRequest(method, params) }));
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

describe('Send in the chat', () => {
  it('presses Enter alone, once the computer says late that it has the message', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let answer!: () => void;
    const late = new Promise<void>((resolve) => {
      answer = resolve;
    });
    mockRequest.mockRejectedValueOnce(new TimeoutError('The computer took too long to answer.', late)).mockResolvedValue(null);
    setDraftText('chat1', 'Run the tests');
    const renderer = createRoot();
    // A session that works: with an empty field the button is Stop, but for text that waits for its Enter.
    await act(async () => renderer.render(<ChatComposer sessionId="chat1" cli="Claude" state="busy" onOpenTerminal={() => {}} />));
    expect(await pressLabel(renderer, 'Send')).toBe(true);
    await act(async () => void (await new Promise((done) => setTimeout(done, 0))));
    expect(alert.mock.calls.map(([title]) => title)).toEqual(['No answer']);
    expect(getDraft('chat1').text).toBe('Run the tests');
    await act(async () => answer());
    expect(getDraft('chat1').text).toBe('');
    expect(await pressLabel(renderer, 'Send')).toBe(true);
    expect(mockRequest.mock.calls.map(([, [, data]]) => data)).toEqual(['Run the tests', '\r']);
    expect(await pressLabel(renderer, 'Stop')).toBe(true);
    await act(async () => renderer.unmount());
    alert.mockRestore();
  });

  it('stays shut while the message is on its way, on a composer built again too', async () => {
    mockRequest.mockClear().mockImplementation(() => new Promise(() => {}));
    setDraftText('chat2', 'Run the tests');
    const composer = <ChatComposer sessionId="chat2" cli="Claude" state="idle" onOpenTerminal={() => {}} />;
    const first = createRoot();
    await act(async () => first.render(composer));
    expect(await pressLabel(first, 'Send')).toBe(true);
    await act(async () => first.unmount());
    const again = createRoot();
    await act(async () => again.render(composer));
    expect(await pressLabel(again, 'Send')).toBe(false);
    expect(mockRequest).toHaveBeenCalledTimes(1);
    await act(async () => again.unmount());
  });
});
