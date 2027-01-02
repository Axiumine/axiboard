// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { getDraft, setDraftText } from '@/sessions/drafts';
import { ChatComposer } from '../ChatComposer';

// On a phone the chat's field takes the room of the buttons at its left while the user writes, and a command typed anywhere
// in it is completed by the list over the field, with the keyboard open.

const mockDevice = { layout: 'compact', onComputer: false, isKeyboardUp: true };
let mockPanel: { onRan: (entry: object) => void };
const mockCursor = jest.fn<(id: string, at: number) => void>();
const mockReplace = jest.fn<(id: string, text: string) => void>();
const mockSelection = jest.fn<(start: number, end: number) => void>();
let mockList: { text: string; onPick: (text: string) => void };
let mockField: { ref: { current: object | null }; onChangeText: (text: string) => void; onSelectionChange: (event: object) => void; onFocus: () => void; onBlur: () => void };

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
jest.mock('@/dictation/dictation', () => ({ cursorMoved: (id: string, at: number) => mockCursor(id, at), replaceDraft: (id: string, text: string) => mockReplace(id, text), useDictation: () => false }));
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => false }));
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../AttachmentStrip', () => ({ AttachmentStrip: () => null }));
jest.mock('../useAttachments', () => ({ useAttachments: () => ({ items: [], uploading: false }) }));
jest.mock('../CommandsButton', () => ({
  useCommandsPanel: (props: typeof mockPanel) => {
    mockPanel = props;
    return { dock: null, button: null };
  },
}));
jest.mock('../CommandSuggestions', () => ({
  CommandSuggestions: (props: typeof mockList) => {
    mockList = props;
    return null;
  },
}));
jest.mock('../ComposerField', () => ({
  ComposerField: (props: typeof mockField) => {
    mockField = props;
    props.ref.current = { setSelection: mockSelection };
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
/** What the field says as the user types: the text, then where the cursor is. */
async function type(text: string, cursor = text.length) {
  await act(async () => mockField.onChangeText(text));
  await act(async () => mockField.onSelectionChange({ nativeEvent: { selection: { start: cursor, end: cursor } } }));
}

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

// On Android a view that may be collapsed takes what it holds out and in again as it changes: a sheet of a button, open
// then, was made again, and the keyboard of its search closed as it opened.
it('never lets Android make the buttons again, covered or not', async () => {
  const isKept = () => root.container.queryAll((view) => view.props.testID === 'composer-tools')[0]?.props.collapsable;
  await act(async () => mockField.onFocus());
  expect(isKept()).toBe(false);
  await type('fix');
  expect([areCovered(), isKept()]).toEqual([true, false]);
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

it('completes a command wherever the cursor is, and the cursor goes after the pick', async () => {
  await type('fix it /re now', 10);
  expect(mockList.text).toBe('/re');
  await act(async () => mockList.onPick('/review '));
  expect(getDraft('w1').text).toBe('fix it /review now');
  expect([mockSelection.mock.calls, mockCursor.mock.calls.at(-1)]).toEqual([[[15, 15]], ['w1', 15]]);
  expect(mockList.text).toBe('fix it /review now');
  // What is typed next moves the cursor by itself.
  await type('fix it /review it now', 17);
  expect(mockSelection).toHaveBeenCalledTimes(1);
});

it('gives the list the whole text where no command is at the cursor, and where the buttons have their room', async () => {
  await type('ask @rev');
  expect(mockList.text).toBe('ask @rev');
  await act(async () => mockList.onPick('ask @reviewer '));
  expect(mockReplace).toHaveBeenCalledWith('w1', 'ask @reviewer ');
  mockDevice.layout = 'expanded';
  await draw();
  await type('fix it /re');
  expect(mockList.text).toBe('fix it /re');
});

it('shows the terminal for a command of the panel that opens a menu there', async () => {
  await act(async () => mockPanel.onRan({}));
  expect(onOpenTerminal).not.toHaveBeenCalled();
  await act(async () => mockPanel.onRan({ flags: ['opensMenu'] }));
  expect(onOpenTerminal).toHaveBeenCalledTimes(1);
});
