// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { getDraft, setDraftText } from '@/sessions/drafts';
import { ChatComposer } from '../ChatComposer';

// On a phone the chat's field takes the room of the buttons at its left while the user writes, and the keyboard's "/" is
// the button it covers.

const mockDevice = { layout: 'compact', onComputer: false, isKeyboardUp: true };
type Panel = { onInsert: (text: string, at: number | null) => void; onRan: (entry: object, at: number | null) => void };
let mockPanel: Panel;
const mockOpenAt = jest.fn<(at: number) => void>();
const mockCursor = jest.fn<(id: string, at: number) => void>();
let mockField: { onChangeText: (text: string) => void; onFocus: () => void; onBlur: () => void };

jest.mock('@/store/connection', () => ({ useCapability: () => false, useConnection: () => 'Test Mac', request: async () => null }));
jest.mock('react-native-keyboard-controller', () => ({ useKeyboardState: (read: (state: object) => unknown) => read({ isVisible: mockDevice.isKeyboardUp }) }));
jest.mock('@/layout/size', () => ({ useLayoutClass: () => mockDevice.layout }));
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockDevice?.onComputer ?? false;
  },
}));
jest.mock('@/components/ChatView', () => ({ CHAT_COLUMN: 760 }));
jest.mock('@/components/session/PermissionAnswer', () => ({ useAskedCard: () => null }));
jest.mock('@/agents/queries', () => ({ useSessionAgents: () => [] }));
jest.mock('@/dictation/dictation', () => ({ cursorMoved: (id: string, at: number) => mockCursor(id, at), replaceDraft: () => {}, useDictation: () => false }));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => false }));
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../AttachmentStrip', () => ({ AttachmentStrip: () => null }));
jest.mock('../useAttachments', () => ({ useAttachments: () => ({ items: [], uploading: false }) }));
jest.mock('../CommandsButton', () => ({
  useCommandsPanel: (props: Panel) => {
    mockPanel = props;
    return { dock: null, button: null, openAt: mockOpenAt };
  },
}));
jest.mock('../CommandSuggestions', () => ({ CommandSuggestions: () => null }));
jest.mock('../ComposerField', () => ({
  ComposerField: (props: typeof mockField) => {
    mockField = props;
    return null;
  },
}));
jest.mock('../HeldNotice', () => ({ HeldNotice: () => null, useHeldMessage: () => ({ held: false, looking: false, unlessHidden: (go: () => void) => go() }) }));
jest.mock('../ImproveButton', () => ({ useImproveButton: () => null }));
jest.mock('../SendButton', () => ({ SendButton: () => null, StopButton: () => null }));
jest.mock('../StateStrip', () => ({ StateStrip: () => null }));
jest.mock('../DictationButton', () => ({ DICTATION_ROOM: 0, DictationButton: () => null }));
jest.mock('../DictationStrip', () => ({ DictationStrip: () => null }));

const onOpenTerminal = jest.fn();
let root: ReturnType<typeof createRoot>;
const draw = () => act(async () => root.render(<ChatComposer sessionId="w1" cli="Claude" state="idle" onOpenTerminal={onOpenTerminal} />));
const areCovered = () => root.container.queryAll((view) => view.props.testID === 'composer-tools')[0]?.props.accessibilityElementsHidden;
const type = (text: string) => act(async () => mockField.onChangeText(text));

beforeEach(async () => {
  jest.clearAllMocks();
  Object.assign(mockDevice, { layout: 'compact', onComputer: false, isKeyboardUp: true });
  setDraftText('w1', '');
  root = createRoot();
  await draw();
});
afterEach(() => act(async () => root.unmount()));

it('covers the buttons while there is a text being written, and gives them back with the text kept', async () => {
  await act(async () => mockField.onFocus());
  expect(areCovered()).toBe(false);
  await type('fix');
  expect(areCovered()).toBe(true);
  await act(async () => mockField.onBlur());
  expect([areCovered(), getDraft('w1').text]).toEqual([false, 'fix']);
});

it('gives them back when the keyboard goes, and never covers them where there is room', async () => {
  await act(async () => mockField.onFocus());
  await type('fix');
  mockDevice.isKeyboardUp = false;
  await draw();
  expect(areCovered()).toBe(false);
  mockDevice.isKeyboardUp = true;
  mockDevice.layout = 'expanded';
  await draw();
  expect(areCovered()).toBe(false);
  Object.assign(mockDevice, { layout: 'compact', onComputer: true });
  await draw();
  expect(areCovered()).toBe(false);
});

it('opens the commands where the slash was typed, and a pick takes its place', async () => {
  await type('fix it ');
  await type('fix it /');
  expect(mockOpenAt.mock.calls).toEqual([[7]]);
  await act(async () => mockPanel.onInsert('/review ', 7));
  expect([getDraft('w1').text, mockCursor.mock.calls.at(-1)]).toEqual(['fix it /review ', ['w1', 15]]);
});

it('takes the slash away when the command was run instead', async () => {
  await type('/');
  await act(async () => mockPanel.onRan({ flags: ['opensMenu'] }, 0));
  expect([getDraft('w1').text, onOpenTerminal.mock.calls.length]).toEqual(['', 1]);
  await type('keep');
  await act(async () => mockPanel.onRan({}, null));
  expect([getDraft('w1').text, onOpenTerminal.mock.calls.length]).toEqual(['keep', 1]);
});

it('leaves the slash to the list over the field where there is room for the buttons', async () => {
  mockDevice.layout = 'expanded';
  await draw();
  await type('/');
  expect(mockOpenAt).not.toHaveBeenCalled();
});
