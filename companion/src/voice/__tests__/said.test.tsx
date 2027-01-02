// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a device says to the voice of the computer, typed or dictated, and what
// came of it: a list is chosen from with a press, and what went wrong is said.
import { act } from 'react';
import { TextInput } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { VoiceTurnDto } from '@axiboard/shared/remote/dto-voice';
import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { VoiceSaid } from '@/components/voice/VoiceSaid';
import { cancelDictation } from '@/dictation/dictation';
import type { MicrophoneListener } from '@/dictation/model';
import { fakeAppState } from '@/overview/testing/app-state';
import { queryClient } from '@/remote/query';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
let mockOffered = true;
let mockMicrophone: MicrophoneListener | null = null;
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/dictation/microphone', () => ({
  askForMicrophone: async () => {},
  openMicrophone: async (listener: MicrophoneListener) => {
    mockMicrophone = listener;
    return () => {};
  },
}));
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => mockOffered,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const turn = (change: Partial<VoiceTurnDto> = {}): VoiceTurnDto => ({ id: 1, said: 'open the tests', action: '', name: '', outcome: '', state: 'working', isThinking: false, card: null, ...change });
let turns: VoiceTurnDto[];
let answers: Record<string, () => unknown>;
const asked = (method: string) => mockRequest.mock.calls.filter(([name]) => name === method).map(([, params]) => params);
const mounted: ReturnType<typeof createRoot>[] = [];
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function show() {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <VoiceSaid />
      </QueryClientProvider>,
    );
  });
  await settle();
  const field = () => renderer.container.queryAll((node) => node.type === 'TextInput' || (node.type as unknown) === TextInput)[0];
  return {
    all: () => textsOf(renderer).join('\n'),
    value: () => field()?.props.value as string,
    write: (text: string) =>
      act(async () => {
        (field()?.props.onChangeText ?? field()?.props.onChange)?.(text);
      }),
    pressIcon: async (label: string) => {
      expect(await pressLabel(renderer, label)).toBe(true);
      await settle();
    },
    press: async (label: string) => {
      const was = await pressText(renderer, label);
      await settle();
      return was;
    },
  };
}

beforeEach(() => {
  fakeAppState();
  mockOffered = true;
  turns = [];
  answers = { 'get-voice-turns': () => turns, 'say-to-voice': () => turns, 'get-dictation': () => ({ isReady: true }), 'finish-dictation': () => ({ text: 'Open the notes.', isPartial: false }), 'pick-for-voice': () => ({ ok: true }) };
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) => answers[method]?.() ?? { ok: true });
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  await act(async () => {
    cancelDictation();
  });
  queryClient.clear();
});

describe('speaking to the voice from a device', () => {
  it('sends what is written, and shows what came of it', async () => {
    const page = await show();
    await page.write('  open the tests ');
    turns = [turn({ action: 'Open', name: 'tests', outcome: 'It is in front of you.', state: 'done' })];
    await page.press('Send');
    expect(asked('say-to-voice')).toEqual([['open the tests']]);
    expect(page.value()).toBe('');
    expect(page.all()).toMatch(/open the tests\nOpen “tests”\nIt is in front of you\./);
  });

  it('keeps the words that did not get there, and sends nothing for none', async () => {
    const page = await show();
    await page.press('Send');
    expect(asked('say-to-voice')).toEqual([]);
    answers['say-to-voice'] = () => {
      throw new Error('Not connected to the computer');
    };
    await page.write('open the tests');
    await page.press('Send');
    expect(page.value()).toBe('open the tests');
    expect(page.all()).toContain('Not connected to the computer');
  });

  it('writes what is dictated in the field, to be read before it is sent', async () => {
    const page = await show();
    await page.write('Please');
    await page.pressIcon('Dictate');
    await act(async () => {
      mockMicrophone!.onSound(new Int16Array(16_000).fill(3000));
    });
    await page.pressIcon('Finish dictating');
    expect(page.value()).toBe('Please Open the notes.');
    expect(asked('say-to-voice')).toEqual([]);
  });

  it('has a line of a list chosen with a press, and says when the list is gone', async () => {
    turns = [
      turn({
        state: 'asks',
        outcome: 'Click it.',
        card: {
          title: 'Which one?',
          isChoice: true,
          rows: [
            { text: 'Open', name: 'notes.md', detail: 'App' },
            { text: 'Open', name: 'tests', at: 0 },
          ],
        },
      }),
    ];
    const page = await show();
    await page.press('Open · “notes.md” · App');
    expect(asked('pick-for-voice')).toEqual([[1, 1]]);
    answers['pick-for-voice'] = () => ({ ok: false });
    await page.press('Open · “notes.md” · App');
    expect(page.all()).toContain('This list is no longer open');
    answers['pick-for-voice'] = () => {
      throw new Error('Not connected');
    };
    await page.press('Open · “notes.md” · App');
    expect(page.all()).toContain('Not connected');
  });

  it('reads a list that is not to choose from, and stops what is being done', async () => {
    turns = [turn({ isThinking: true, card: { title: 'Open todos', isChoice: false, rows: [{ text: 'Write the manual' }] } })];
    const page = await show();
    expect(page.all()).toMatch(/Working…\nOpen todos\nWrite the manual/);
    expect(await page.press('Write the manual')).toBe(false);
    await page.press('Stop');
    expect(asked('stop-voice-thinking')).toHaveLength(1);
    answers['stop-voice-thinking'] = () => {
      throw new Error('Not connected');
    };
    await page.press('Stop');
    expect(page.all()).toContain('Not connected');
  });

  it('is not there with a computer from before it', async () => {
    mockOffered = false;
    const page = await show();
    expect(page.all()).toBe('');
    expect(mockRequest).not.toHaveBeenCalledWith('get-voice-turns', undefined);
  });
});
