// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone of the terminal's field: the words go in the line that is being written, which is not the chat's message.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, textsOf } from '@/activity/testing/press';
import type { MicrophoneListener } from '@/dictation/model';
import { fakeAppState } from '@/overview/testing/app-state';
import { getDraft, lineOf, setDraftText } from '@/sessions/drafts';
import { TerminalComposer } from '../TerminalComposer';

let mockMicrophone: MicrophoneListener | null = null;
let mockPick: ((text: string) => void) | null = null;
let mockInsert: ((text: string) => void) | null = null;
let mockImproved: ((text: string) => void) | null = null;
let mockIsShut = false;

jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => 'Test Mac', request: async (method: string) => (method === 'finish-dictation' ? { text: 'run the tests', isPartial: false } : { ok: true }) }));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => true }));
jest.mock('@/shell/touch', () => ({ ...jest.requireActual<typeof import('@/shell/touch')>('@/shell/touch'), useTouchKeys: () => false }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/dictation/microphone', () => ({
  askForMicrophone: async () => {},
  openMicrophone: async (listener: MicrophoneListener) => {
    mockMicrophone = listener;
    return () => {
      mockMicrophone = null;
    };
  },
}));
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../AttachmentStrip', () => ({ AttachmentStrip: () => null }));
jest.mock('../CommandSuggestions', () => ({
  CommandSuggestions: ({ onPick }: { onPick: (text: string) => void }) => {
    mockPick = onPick;
    return null;
  },
}));
jest.mock('../CommandsButton', () => ({
  useCommandsPanel: ({ onInsert }: { onInsert: (text: string) => void }) => {
    mockInsert = onInsert;
    return { dock: null, button: null };
  },
}));
jest.mock('../ImproveButton', () => ({
  useImproveButton: ({ setText }: { setText: (text: string) => void }) => {
    mockImproved = setText;
    return null;
  },
}));
jest.mock('../SendButton', () => ({
  SendButton: ({ disabled }: { disabled: boolean }) => {
    mockIsShut = disabled;
    return null;
  },
}));
jest.mock('../useAttachments', () => ({ useAttachments: () => ({ paths: [], items: [] }) }));

let renderer: ReturnType<typeof createRoot>;
let count = 0;
let session = '';
const line = () => getDraft(lineOf(session)).text;
const write = (text: string) => act(async () => setDraftText(lineOf(session), text));
const field = () => renderer.container.queryAll((node) => node.type === 'TextInput')[0]!;
const press = async (label: string) => expect(await pressLabel(renderer, label)).toBe(true);
const say = async () => {
  await press('Dictate');
  await act(async () => mockMicrophone!.onSound(new Int16Array(16_000).fill(9000)));
};

beforeEach(async () => {
  session = `s${++count}`;
  fakeAppState();
  renderer = createRoot();
  await act(async () => renderer.render(<TerminalComposer sessionId={session} session={{ type: 'terminal' }} send={() => {}} />));
});
afterEach(async () => {
  await act(async () => renderer.unmount());
});

describe('dictation in the terminal', () => {
  it('goes at the cursor of the line, and Send waits for it', async () => {
    await write('please now');
    await act(async () => field().props.onSelectionChange({ nativeEvent: { selection: { start: 6, end: 6 } } }));
    await say();
    expect(textsOf(renderer)).toContain('Listening');
    expect(mockIsShut).toBe(true);
    await press('Finish dictating');
    expect(line()).toBe('please run the tests now');
    expect(mockIsShut).toBe(false);
    expect(getDraft(session).text).toBe('');
  });

  it('goes after what the app itself put in the line', async () => {
    await act(async () => mockPick!('/review '));
    await say();
    await press('Finish dictating');
    expect(line()).toBe('/review run the tests');
    await act(async () => mockInsert!('git status'));
    expect(line()).toBe('/review run the tests git status');
    await act(async () => mockImproved!('Run them'));
    expect(line()).toBe('Run them');
    await act(async () => field().props.onChangeText('Run them all'));
    expect(line()).toBe('Run them all');
  });
});
