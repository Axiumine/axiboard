// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice on the phone and in Axiboard Remote: the engines of the
// computer, what a phone may not change, and a try with its own microphone.
import { act } from 'react';
import { Alert } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import type { LocalModelsDto } from '@axiboard/shared/remote/dto-local-model';
import type { SpeechEngineDto } from '@axiboard/shared/remote/dto-speech';
import { FIELDS } from '@axiboard/shared/settings-model';
import { pressText, textsOf } from '@/activity/testing/press';
import { cancelDictation } from '@/dictation/dictation';
import type { MicrophoneListener } from '@/dictation/model';
import { fakeAppState } from '@/overview/testing/app-state';
import { queryClient } from '@/remote/query';
import { CatalogTab } from '../CatalogTab';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();
let mockIsShown = true;
/** A method that the computer, an older one, does not have. */
let mockMissing = '';
let mockMicrophone: MicrophoneListener | null = null;

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/layout/shown', () => ({ useShown: () => mockIsShown }));
jest.mock('@/dictation/microphone', () => ({
  askForMicrophone: async () => {},
  openMicrophone: async (listener: MicrophoneListener) => {
    mockMicrophone = listener;
    return () => {
      mockMicrophone = null;
    };
  },
}));
jest.mock('@/components/settings/ClaudeAccountsSection', () => ({ ClaudeAccountsSection: () => null }));
jest.mock('@/components/voice/VoiceNow', () => ({ VoiceNow: () => null }));
jest.mock('@/components/settings/AppUpdateSection', () => ({ AppUpdateSection: () => null }));
jest.mock('@/components/database/DatabaseSection', () => ({ DatabaseSection: () => null }));
jest.mock('@/components/settings/found', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SettingRow: View, SettingsScroll: View };
});
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: (method: string) => method !== mockMissing,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const GB = 1e9;
const engine = (change: Partial<SpeechEngineDto> = {}): SpeechEngineDto => ({
  id: 'parakeet',
  name: 'Parakeet',
  state: 'missing',
  bytes: 0,
  totalBytes: 0.74 * GB,
  error: null,
  isBest: true,
  isUsed: false,
  license: { name: 'CC BY 4.0', url: 'https://example.com/licence', credit: 'Made by its makers', page: 'https://example.com/model' },
  ...change,
});

let values: Record<string, unknown>;
/** What a newer computer says of itself beside the values. */
let options: Record<string, unknown>;
let engines: SpeechEngineDto[];
let isReady: boolean;
let local: LocalModelsDto;
/** The shortcuts of the computer; an older one does not say them. */
let keys: unknown;
let refusal: string | null;
const asked = (method: string) => mockRequest.mock.calls.filter(([name]) => name === method).map(([, params]) => params);
const ANSWERS: Record<string, () => unknown> = {
  'get-global-settings': () => ({ values, options: { harnesses: [], shellProfiles: [], terminalEngine: { engine: 'pty' }, templatesDir: '', ...options } }),
  'get-speech': () => ({ unavailable: null, engines }),
  'get-dictation': () => ({ isReady }),
  'get-local-model': () => local,
  'save-global-settings': () => ({ ok: true }),
  'finish-dictation': () => ({ text: 'Good morning.', isPartial: false }),
  'get-computer-shortcuts': () => keys,
};

const mounted: ReturnType<typeof createRoot>[] = [];
beforeEach(() => {
  jest.restoreAllMocks();
  fakeAppState();
  values = { ...Object.fromEntries(FIELDS.filter((field) => field.tab === 'voice').map((field) => [field.key, field.default])), disabledHarnesses: [] };
  options = {};
  engines = [engine()];
  isReady = true;
  local = { isRunning: true, problem: null, models: [] };
  keys = undefined;
  mockMissing = '';
  refusal = null;
  mockIsShown = true;
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) => ANSWERS[method]?.() ?? { error: refusal });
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

/** What was asked is answered, and what that asks in its turn. */
const settle = async () => {
  for (let turn = 0; turn < 3; turn++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
    });
};
/** What the user answers to the next question; gives back how it was asked. */
const answer = (label: string) =>
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find(({ text }) => text === label)?.onPress?.();
  });

async function show() {
  const renderer = createRoot();
  mounted.push(renderer);
  const draw = () =>
    act(async () => {
      renderer.render(
        <QueryClientProvider client={queryClient}>
          <CatalogTab tab="voice" />
        </QueryClientProvider>,
      );
    });
  await draw();
  await settle();
  return {
    draw,
    texts: () => textsOf(renderer),
    all: () => textsOf(renderer).join('\n'),
    press: async (label: string) => {
      const isPressed = await pressText(renderer, label);
      await settle();
      return isPressed;
    },
    progress: () => renderer.container.queryAll((n) => n.props.accessibilityRole === 'progressbar').map((n) => n.props.accessibilityValue as unknown),
  };
}

describe('the engines of the computer', () => {
  it('say how much they take and under which licence, before the user says yes to one', async () => {
    const tab = await show();
    expect(tab.texts()).toEqual(expect.arrayContaining(['Parakeet', 'Best for this computer', '740 MB to download', 'CC BY 4.0']));
    const no = answer('Cancel');
    await tab.press('Download');
    expect(no).toHaveBeenCalledWith('Download Parakeet?', expect.stringMatching(/^740 MB on the computer’s disk[^]*even if you leave[^]*Made by its makers\. Licence: CC BY 4\.0\.$/), expect.anything());
    expect(asked('download-speech-engine')).toEqual([]);
    answer('Download');
    await tab.press('Download');
    expect(asked('download-speech-engine')).toEqual([['parakeet']]);
  });

  it('say what else to know of one before it is downloaded', async () => {
    engines = [engine({ note: 'Four languages only.' })];
    expect((await show()).texts()).toContain('Four languages only.');
  });

  it('show how far a download is, and it can be cancelled', async () => {
    engines = [engine({ state: 'downloading', bytes: 0.37 * GB })];
    const tab = await show();
    expect(tab.texts()).toContain('370 MB of 740 MB');
    expect(tab.progress()).toEqual([{ min: 0, max: 100, now: 50 }]);
    expect(tab.texts()).not.toContain('Download');
    await tab.press('Cancel');
    expect(asked('cancel-speech-download')).toEqual([['parakeet']]);
  });

  it('one that is there is chosen, or deleted once the user says so', async () => {
    engines = [engine({ state: 'ready' }), engine({ id: 'other', name: 'Other', state: 'ready', isUsed: true, isBest: false, isSuggested: true, totalBytes: 2.2 * GB })];
    const tab = await show();
    expect(tab.texts().filter((text) => text === 'Suggested')).toHaveLength(1);
    expect(tab.texts()).toEqual(expect.arrayContaining(['In use', '2.2 GB on the computer’s disk']));
    await tab.press('Use');
    expect(asked('use-speech-engine')).toEqual([['parakeet']]);
    answer('Cancel');
    await tab.press('Delete');
    expect(asked('delete-speech-engine')).toEqual([]);
    answer('Delete');
    await tab.press('Delete');
    expect(asked('delete-speech-engine')).toEqual([['parakeet']]);
  });

  it('one that another app of the computer has is used from there, with what is missing', async () => {
    const shared = (change: Partial<SpeechEngineDto>, toDownload: number) => engine({ isBest: false, totalBytes: 0.461 * GB, note: 'It takes a minute.', sharedBy: { app: 'FluidVoice', toDownload }, ...change });
    engines = [shared({}, 1.2e6)];
    const tab = await show();
    expect(tab.texts()).toContain('461 MB on the computer, in the folder of FluidVoice. It is used from there, and nothing is copied. Only the voice detector is missing (1 MB): it comes when you press Use. It takes a minute.');
    expect(tab.texts()).not.toEqual(expect.arrayContaining(['Download']));
    await tab.press('Use');
    expect(asked('use-speech-engine')).toEqual([['parakeet']]);
    const next = async (change: Partial<SpeechEngineDto>) => {
      engines = [shared(change, 0)];
      await act(async () => {
        await queryClient.invalidateQueries({ queryKey: ['speech'] });
      });
      await settle();
    };
    await next({ state: 'downloading' });
    expect(tab.texts()).toEqual(expect.arrayContaining(['Getting the voice detector, which every engine needs…', 'Cancel']));
    expect(tab.progress()).toEqual([]);
    await next({ state: 'ready', isUsed: true, note: undefined });
    expect(tab.texts()).toEqual(expect.arrayContaining(['In use', '461 MB on the computer, in the folder of FluidVoice. It is used from there, and nothing is copied.']));
    expect(tab.texts()).not.toContain('Use');
    expect(tab.texts()).not.toContain('Delete');
  });

  it('the last one is deleted by who knows that Always listening goes with it', async () => {
    const off = /^It can be downloaded again\.\s+Always listening turns off with it\.$/;
    const said = async () => {
      const no = answer('Cancel');
      await tab.press('Delete');
      return no.mock.lastCall?.[1];
    };
    engines = [engine({ state: 'ready', isUsed: true }), engine({ id: 'other', name: 'Other' })];
    values = { ...values, voiceAlwaysListening: true };
    const tab = await show();
    expect(await said()).toMatch(off);
    engines = [engines[0]!, engine({ id: 'other', name: 'Other', state: 'ready' })];
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['speech'] });
    });
    await settle();
    expect(await said()).toBe('It can be downloaded again.');
  });

  it('say why one did not come, a full disk in words of its own, and what the computer refuses', async () => {
    engines = [engine({ state: 'partial', bytes: 0.1 * GB, error: { code: 'disk-full', message: 'needs 900000000 bytes', needed: 0.9 * GB, free: 0.2 * GB } }), engine({ id: 'other', name: 'Other', error: { code: 'network', message: 'The connection was lost', needed: null, free: null } })];
    const tab = await show();
    expect(tab.texts()).toContain('There is not enough room on the computer’s disk: the download needs 900 MB, and 200 MB are free.');
    expect(tab.texts()).toContain('The connection was lost');
    engines = [engine({ state: 'partial', bytes: 0.1 * GB })];
    refusal = 'It is being used.';
    const yes = answer('Delete');
    await tab.press('Delete');
    expect(yes).toHaveBeenLastCalledWith('Delete Parakeet from the computer?', 'The 100 MB that came are lost, and a download starts from the beginning.', expect.anything());
    expect(asked('delete-speech-engine')).toEqual([['parakeet']]);
    expect(tab.texts()).toContain('It is being used.');
    mockRequest.mockRejectedValueOnce(new Error('Not connected'));
    answer('Download');
    await tab.press('Resume');
    expect(tab.texts()).toContain('Not connected');
  });
});

describe('what opens the microphone of the computer', () => {
  it('is changed from here, with the keys shown and removed', async () => {
    options = { allFromDevices: true };
    values = { ...values, voiceAlwaysListening: true };
    const tab = await show();
    expect(tab.all()).not.toContain('Only on ');
    expect(tab.texts()).toEqual(expect.arrayContaining(['Ctrl+Alt+V', 'Keys are recorded in Axiboard Remote.']));
    await tab.press('Remove');
    expect(asked('set-global-settings')).toEqual([[{ voiceShortcut: '' }]]);
  });

  it('takes keys chosen from the lists, and none that the system or a command of the computer has', async () => {
    options = { allFromDevices: true };
    keys = { isMac: true, changes: {} };
    const tab = await show();
    expect(tab.texts()).toContain('⌃⌥V');
    await tab.press('Change');
    await tab.press('⌥ Option');
    await tab.press('⌃ Control');
    await tab.press('⌘ Command');
    await tab.press('⇧ Shift');
    expect(tab.texts()).toContain('⇧⌘V');
    await tab.press('Use these keys');
    expect(asked('set-global-settings')).toEqual([[{ voiceShortcut: 'Cmd+Shift+KeyV' }]]);
  });

  it('is shown as it is by an older computer, and is not to be changed from here', async () => {
    values = { ...values, voiceAlwaysListening: true, voiceMicrophone: 'Desk microphone' };
    const tab = await show();
    expect(tab.texts()).toEqual(expect.arrayContaining(['Speak a command', 'Ctrl+Alt+V', 'Desk microphone', 'Always listening', 'On']));
    expect(tab.texts().filter((text) => text.startsWith('Only on '))).toHaveLength(12);
    expect(await tab.press('On')).toBe(false);
    expect(asked('set-global-settings')).toEqual([]);
  });

  it('says what an empty one means', async () => {
    values = { ...values, voiceShortcut: '' };
    const tab = await show();
    expect(tab.texts()).toEqual(expect.arrayContaining(['Not set', 'The system’s', 'Off']));
  });
});

describe('the model for commands', () => {
  it('is picked among those the computer has, or is none', async () => {
    local.models = [
      { name: 'small:4b', bytes: 4 * GB },
      { name: 'other', bytes: GB },
    ];
    const tab = await show();
    expect(tab.texts()).toEqual(expect.arrayContaining(['None', 'small:4b', 'other', 'A new model is downloaded at the computer, in its Settings › Voice.']));
    await tab.press('other');
    expect(JSON.stringify(mockRequest.mock.calls)).toContain('"voiceModel":"other"');
  });

  it('says that Ollama does not answer, or what is wrong with the model, and looks again', async () => {
    local.isRunning = false;
    const tab = await show();
    expect(tab.all()).toContain('Ollama does not answer on the computer.');
    local.problem = 'The address of Ollama is not on this computer, so nothing was sent to it.';
    await tab.press('Look again');
    expect(tab.all()).toContain('The computer says: The address of Ollama is not on this computer, so nothing was sent to it.');
    local = { isRunning: true, problem: 'This model cannot use tools.', models: [] };
    await tab.press('Look again');
    expect(tab.all()).toContain('The computer says: This model cannot use tools.');
    local.problem = null;
    await tab.press('Look again');
    expect(tab.all()).not.toMatch(/Look again|cannot use tools/);
  });

  it('is only written on a computer that does not tell which it has', async () => {
    mockMissing = 'get-local-model';
    const tab = await show();
    expect(tab.texts()).toContain('Model for commands');
    expect(asked('get-local-model')).toEqual([]);
    expect(tab.all()).not.toMatch(/None|Look again|A new model/);
  });
});

describe('a try', () => {
  it('is written on the page, and goes with it', async () => {
    const tab = await show();
    await tab.press('Start');
    await act(async () => {
      mockMicrophone!.onSound(new Int16Array(16_000).fill(3000));
    });
    expect(tab.texts()).toContain('0:01 of 2:00');
    await tab.press('Done');
    expect(mockMicrophone).toBeNull();
    expect(tab.texts()).toContain('Good morning.');
    await tab.press('Start');
    expect(tab.texts()).not.toContain('Good morning.');
  });

  it('closes the microphone when another screen covers the page', async () => {
    const tab = await show();
    await tab.press('Start');
    expect(mockMicrophone).not.toBeNull();
    mockIsShown = false;
    await tab.draw();
    await settle();
    expect(mockMicrophone).toBeNull();
  });

  it('waits for an engine', async () => {
    isReady = false;
    const tab = await show();
    expect(tab.texts()).toContain('It needs an engine first: download one above, or use one that is on the computer’s disk.');
    expect(tab.texts()).not.toContain('Start');
  });
});
