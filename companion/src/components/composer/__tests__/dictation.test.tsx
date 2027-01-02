// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useDictation } from '@/dictation/dictation';
import { MicrophoneRefused, type MicrophoneListener } from '@/dictation/model';
import { fakeAppState } from '@/overview/testing/app-state';
import { getDraft, setDraftText } from '@/sessions/drafts';
import { ChatComposer } from '../ChatComposer';

let mockMethods: string[] = [];
let mockIsReady = true;
let mockAsk: () => Promise<void> = async () => {};
let mockMicrophone: MicrophoneListener | null = null;
let mockCalls: string[] = [];
let mockPick: ((text: string) => void) | null = null;
const mockOpenSettings = jest.fn(async () => {});

jest.mock('@/store/connection', () => ({
  useCapability: (method: string) => mockMethods.includes(method),
  useConnection: () => 'computer',
  request: async (method: string) => {
    mockCalls.push(method);
    return method === 'finish-dictation' ? { text: 'Axiboard, stop all the sessions.', isPartial: false } : { ok: true };
  },
}));
jest.mock('@tanstack/react-query', () => ({ useQuery: ({ enabled }: { enabled: boolean }) => ({ data: enabled ? { isReady: mockIsReady } : undefined }) }));
jest.mock('@/projects/queries', () => ({ act: jest.fn() }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '0123456789abcdef' }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/dictation/microphone', () => ({
  askForMicrophone: () => mockAsk(),
  openMicrophone: async (listener: MicrophoneListener) => {
    mockMicrophone = listener;
    return () => {
      mockMicrophone = null;
    };
  },
  openMicrophoneSettings: () => mockOpenSettings(),
}));
jest.mock('@/photos/editing', () => ({ canEdit: () => false, editPhotos: jest.fn() }));
jest.mock('@/components/ChatView', () => ({ CHAT_COLUMN: 760 }));
jest.mock('../AttachButton', () => ({ AttachButton: () => null }));
jest.mock('../useAttachments', () => ({ useAttachments: () => ({ items: [], uploading: false }) }));
jest.mock('../CommandsButton', () => ({ useCommandsPanel: () => ({ dock: null, button: null }) }));
jest.mock('../CommandSuggestions', () => ({
  CommandSuggestions: ({ onPick }: { onPick: (text: string) => void }) => {
    mockPick = onPick;
    return null;
  },
}));
jest.mock('../ImproveButton', () => ({ useImproveButton: () => null }));
jest.mock('../useWriting', () => ({ useWriting: () => ({ isPhone: false, isWriting: false }) }));
jest.mock('../StateStrip', () => ({ StateStrip: () => null }));

type Root = ReturnType<typeof createRoot>;
let root: Root;
let session = 0;
let id = '';
const all = () => root.container.queryAll((node) => typeof node.type === 'string');
const byLabel = (label: string) => all().filter((node) => node.props.accessibilityLabel === label);
const texts = () =>
  all()
    .filter((node) => node.type === 'Text')
    .map((node) => node.children.join(''));
const field = () => all().find((node) => node.type === 'TextInput')!;
const press = (label: string) =>
  act(async () => {
    const pressable = byLabel(label)[0] ?? all().find((node) => node.props.accessibilityRole === 'button' && node.queryAll((one) => one.children.join('') === label).length)!;
    pressable.props.onClick({ stopPropagation: () => {} });
  });
const speak = () =>
  act(async () => {
    mockMicrophone!.onSound(new Int16Array(16_000).fill(9000));
  });
const show = async (sessionId = id, visible = true) => {
  await act(async () => {
    root.render(<ChatComposer sessionId={sessionId} cli="Claude" state="idle" onOpenTerminal={() => {}} visible={visible} />);
  });
};

beforeEach(async () => {
  id = `dictated-${++session}`;
  mockMethods = ['get-dictation', 'start-dictation'];
  mockIsReady = true;
  mockAsk = async () => {};
  mockCalls = [];
  mockOpenSettings.mockClear();
  fakeAppState();
  root = createRoot();
  await show();
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
});

describe('the microphone of the chat', () => {
  it('is there only when the computer has dictation and an engine for it', async () => {
    expect(byLabel('Dictate')).toHaveLength(1);
    mockIsReady = false;
    await show();
    expect(byLabel('Dictate')).toHaveLength(0);
    mockIsReady = true;
    mockMethods = [];
    await show();
    expect(byLabel('Dictate')).toHaveLength(0);
  });

  it('is not opened, nor asked for, before it is tapped', () => {
    expect(mockMicrophone).toBeNull();
    expect(mockCalls).toEqual([]);
  });

  it('puts what was said at the cursor and leaves it there, whatever it says', async () => {
    await act(async () => {
      setDraftText(id, 'Then rest');
    });
    await act(async () => {
      field().props.onSelectionChange({ nativeEvent: { selection: { start: 0, end: 0 } } });
    });
    await press('Dictate');
    await speak();
    expect(texts()).toEqual(expect.arrayContaining(['Listening', '0:01 of 2:00', 'Cancel']));
    const bars = all().find((node) => node.props.testID === 'dictation-levels')!.children as unknown as { props: { style: unknown[] } }[];
    expect((bars.at(-1)!.props.style[1] as { height: number }).height).toBeGreaterThan(10);
    expect(byLabel('Send')[0]!.props.accessibilityState).toMatchObject({ disabled: true });
    await press('Finish dictating');
    expect(getDraft(id).text).toBe('Axiboard, stop all the sessions. Then rest');
    expect(mockCalls).toEqual(['start-dictation', 'send-dictation-piece', 'send-dictation-piece', 'send-dictation-piece', 'send-dictation-piece', 'finish-dictation']);
    expect(mockMicrophone).toBeNull();
    expect(byLabel('Send')[0]!.props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('is closed by Cancel, and the field stays as it was', async () => {
    await press('Dictate');
    await speak();
    await press('Cancel');
    expect(mockMicrophone).toBeNull();
    expect(getDraft(id).text).toBe('');
    expect(texts()).not.toContain('Cancel');
  });

  it('is closed when the chat is left, and what was said is in its field', async () => {
    const left = id;
    await press('Dictate');
    await speak();
    await show('another');
    expect(mockMicrophone).toBeNull();
    expect(getDraft(left).text).toBe('Axiboard, stop all the sessions.');
    expect(getDraft('another').text).toBe('');
  });

  it('is closed when something covers the chat, which is still there: what was said is in its field', async () => {
    await press('Dictate');
    await speak();
    await show(id, false);
    expect(mockMicrophone).toBeNull();
    expect(getDraft(id).text).toBe('Axiboard, stop all the sessions.');
    await show(id, true);
    expect(byLabel('Dictate')).toHaveLength(1);
  });

  it('writes after a command picked from the list, not in the middle of it', async () => {
    await act(async () => {
      setDraftText(id, '/re');
    });
    await act(async () => {
      field().props.onSelectionChange({ nativeEvent: { selection: { start: 3, end: 3 } } });
    });
    await act(async () => {
      mockPick!('/review ');
    });
    await press('Dictate');
    await speak();
    await press('Finish dictating');
    expect(getDraft(id).text).toBe('/review Axiboard, stop all the sessions.');
  });

  it('refused, it says so with the way to the settings', async () => {
    mockAsk = async () => {
      throw new MicrophoneRefused();
    };
    await press('Dictate');
    expect(texts().join(' ')).toMatch(/may not use the microphone/);
    await press('Open settings');
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    await press('Dismiss');
    expect(texts().join(' ')).not.toMatch(/may not use the microphone/);
    expect(useDictation.getState().phase).toBe('idle');
  });
});
