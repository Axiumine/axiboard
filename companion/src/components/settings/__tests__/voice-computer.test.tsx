// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a device does with the local models of the computer, and with the CLIs
// that the user let think about their tasks.
import { act, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import type { LocalModelsDto } from '@axiboard/shared/remote/dto-local-model';
import { pressText, textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { useLocalModels } from '@/settings/local-model';
import { ModelState } from '../ModelState';
import { VoiceThinkers } from '../VoiceThinkers';

const mockRequest = jest.fn<(method: string, params?: unknown[], options?: unknown) => Promise<unknown>>();
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/project/Section', () => ({ Section: ({ children }: { children: unknown }) => children }));
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[], options?: unknown) => mockRequest(method, params, options),
  useCapability: () => true,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const GB = 1e9;
const SMALL = { name: 'small:4b', bytes: 4 * GB, about: 'Quick', isInstalled: true };
const LARGE = { name: 'large:9b', bytes: 8 * GB, about: 'Slower, understands more', isInstalled: false };
let state: LocalModelsDto;
let answers: Record<string, () => unknown>;
const asked = (method: string) => mockRequest.mock.calls.filter(([name]) => name === method).map(([, params]) => params);

function Models({ chosen }: { chosen: string }) {
  return <ModelState models={useLocalModels()} chosen={chosen} />;
}

const mounted: ReturnType<typeof createRoot>[] = [];
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 15));
  });

async function show(node: ReactNode) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(<QueryClientProvider client={queryClient}>{node}</QueryClientProvider>);
  });
  await settle();
  return {
    all: () => textsOf(renderer).join('\n'),
    press: async (label: string) => {
      const was = await pressText(renderer, label);
      await settle();
      return was;
    },
  };
}

/** The user answers the next question with this button. */
const answer = (label: string) =>
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find(({ text }) => text === label)?.onPress?.();
  });

beforeEach(() => {
  jest.restoreAllMocks();
  state = { isRunning: true, problem: null, models: [{ name: SMALL.name, bytes: SMALL.bytes }], all: [SMALL, LARGE], download: null };
  answers = { 'get-local-model': () => state };
  mockRequest.mockReset();
  mockRequest.mockImplementation(async (method) => answers[method]?.() ?? { error: null });
});
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

describe('the local models of the computer', () => {
  it('are downloaded after a question that says how much they take', async () => {
    const page = await show(<Models chosen="small:4b" />);
    expect(page.all()).toMatch(/In use[\s\S]*4 GB on the computer’s disk[\s\S]*About 8 GB to download/);
    const question = answer('Cancel');
    await page.press('Download');
    expect(question).toHaveBeenCalledWith('Download large:9b?', expect.stringContaining('About 8 GB'), expect.anything());
    expect(asked('download-local-model')).toEqual([]);
    answer('Download');
    await page.press('Download');
    expect(asked('download-local-model')).toEqual([['large:9b']]);
  });

  it('show how far a download is, which can be stopped', async () => {
    state.download = { name: LARGE.name, done: 0, total: 0 };
    const page = await show(<Models chosen="small:4b" />);
    expect(page.all()).toContain('Starting…');
    expect(page.all()).not.toContain('Try the model');
    state = { ...state, download: { name: LARGE.name, done: 2 * GB, total: 8 * GB } };
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['local-model'] });
    });
    await settle();
    expect(page.all()).toContain('2 GB of 8 GB');
    await page.press('Cancel');
    expect(asked('cancel-local-model-download')).toHaveLength(1);
  });

  it('say why a download did not start', async () => {
    answers['download-local-model'] = () => ({ error: 'Ollama does not answer on the computer.' });
    answer('Download');
    const page = await show(<Models chosen="" />);
    await page.press('Download');
    expect(page.all()).toContain('Ollama does not answer on the computer.');
    answers['download-local-model'] = () => {
      throw new Error('Not connected to the computer');
    };
    await page.press('Download');
    expect(page.all()).toContain('Not connected to the computer');
  });

  it('are tried with a command in which nothing is done', async () => {
    answers['try-local-model'] = () => ({ ok: true, said: 'Open the settings', ms: 940 });
    const page = await show(<Models chosen="small:4b" />);
    await page.press('Try the model');
    expect(page.all()).toContain('It understood “Open the settings” in 0.9 s. Nothing was done.');
    answers['try-local-model'] = () => ({ ok: false, said: 'Open the settings', error: 'The model answered, but did not understand the command.' });
    await page.press('Try the model');
    expect(page.all()).toContain('did not understand');
    answers['try-local-model'] = () => {
      throw new Error('The computer took too long to answer.');
    };
    await page.press('Try the model');
    expect(page.all()).toContain('took too long');
  });

  it('are not listed while Ollama does not answer', async () => {
    state.isRunning = false;
    const page = await show(<Models chosen="small:4b" />);
    expect(page.all()).not.toMatch(/large:9b|Try the model/);
  });
});

describe('the CLIs that may think about the tasks', () => {
  const CLAUDE = { provider: 'claude', label: 'Claude Code' };

  it('are listed, and the yes to one is taken back', async () => {
    answers['get-voice-thinkers'] = () => [CLAUDE];
    answers['disallow-voice-thinker'] = () => {
      throw new Error('Not connected');
    };
    const page = await show(<VoiceThinkers />);
    await page.press('Stop allowing');
    expect(page.all()).toContain('Claude Code still has your yes');
    answers['disallow-voice-thinker'] = () => [];
    await page.press('Stop allowing');
    expect(asked('disallow-voice-thinker').at(-1)).toEqual(['claude']);
    expect(page.all()).toContain('Claude Code gets nothing more until you say yes again.');
    expect(page.all()).not.toContain('Stop allowing');
  });

  it('take no room when there is none', async () => {
    answers['get-voice-thinkers'] = () => [];
    expect((await show(<VoiceThinkers />)).all()).toBe('');
  });
});
