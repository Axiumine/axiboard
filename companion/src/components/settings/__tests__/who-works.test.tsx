// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// CLIs › Who does the work on the phone and in Axiboard Remote, drawn from the
// shared catalog: the computer clears the model and the effort of the provider
// left behind, and a computer from before does not have the section.
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { FIELDS } from '@axiboard/shared/settings-model';
import { workPatch } from '@axiboard/shared/settings-work';
import { CatalogTab } from '../CatalogTab';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<unknown>>();

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/components/settings/ClaudeAccountsSection', () => ({ ClaudeAccountsSection: () => null }));
jest.mock('@/components/settings/AppUpdateSection', () => ({ AppUpdateSection: () => null }));
jest.mock('@/components/settings/VoiceTry', () => ({ VoiceTry: () => null }));
jest.mock('@/components/database/DatabaseSection', () => ({ DatabaseSection: () => null }));
jest.mock('@/components/settings/found', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SettingRow: View, SettingsScroll: View };
});
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => true,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

type Values = Record<string, unknown>;
const agents = FIELDS.filter((field) => field.tab === 'agents');
const everything = (): Values => ({ ...Object.fromEntries(agents.map((field) => [field.key, field.default ?? null])), disabledHarnesses: [] });
const options = { harnesses: ['claude', 'codex', 'opencode'].map((id) => ({ id, label: id, enabled: true })), shellProfiles: [], terminalEngine: { engine: 'pty' }, templatesDir: '' };

// What the computer holds; it saves as settings-patch.ts does.
let held: Values;
/** The models that Ollama has. */
let local: string[];
const sent = () => mockRequest.mock.calls.filter(([method]) => method === 'set-global-settings').map(([, params]) => params?.[0]);

beforeEach(() => {
  held = everything();
  mockRequest.mockReset();
  local = [];
  mockRequest.mockImplementation((method, params) => {
    if (method === 'get-local-model') return Promise.resolve({ isRunning: true, problem: null, models: local.map((name) => ({ name, bytes: 1 })) });
    if (method === 'get-codex-models')
      return Promise.resolve([
        { slug: 'gpt-a', efforts: ['low', 'high'], visible: true },
        { slug: 'gpt-b', efforts: ['low'], visible: true },
      ]);
    if (method === 'get-global-settings') return Promise.resolve({ values: { ...held }, options });
    const settled = workPatch(held, params?.[0] as Values);
    if (!settled.ok) return Promise.resolve(settled);
    held = { ...held, ...settled.patch };
    return Promise.resolve({ ok: true, settings: { ...held } });
  });
});

const mounted: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  for (const renderer of mounted.splice(0))
    await act(async () => {
      renderer.unmount();
    });
  queryClient.clear();
});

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
        <CatalogTab tab="agents" />
      </QueryClientProvider>,
    );
  });
  await settle();
  const input = (label: string) => renderer.container.queryAll((n) => n.props.accessibilityLabel === label && typeof n.props.onEndEditing === 'function')[0]!.props as any;
  return {
    texts: () => textsOf(renderer),
    pick: async (label: string) => {
      // The computer's lists are asked for after the tab is drawn: a slow machine draws them after more than one wait.
      for (const end = performance.now() + 60_000; performance.now() < end && !textsOf(renderer).includes(label);) await settle();
      expect(await pressText(renderer, label)).toBe(true);
      await settle();
    },
    text: (label: string): unknown => input(label).value,
    type: async (label: string, text: string) => {
      await act(async () => {
        input(label).onFocus();
      });
      await act(async () => {
        input(label).onChangeText(text);
      });
    },
    write: async (label: string, text: string) => {
      await act(async () => {
        input(label).onFocus();
      });
      await act(async () => {
        input(label).onChangeText(text);
      });
      await act(async () => {
        input(label).onEndEditing({ nativeEvent: { text } });
      });
      await settle();
    },
  };
}

it('shows the two roles, and another provider empties the model and the effort of the one before', async () => {
  held = { ...held, workSessionsProvider: 'codex', workSessionsModel: 'gpt-a', workSessionsEffort: 'high' };
  const tab = await show();
  expect(tab.texts()).toEqual(expect.arrayContaining(['Reasoning', 'Local model', 'Sessions started for you', 'Folder settings']));
  expect([tab.text('Sessions started for you: model'), tab.text('Sessions started for you: effort')]).toEqual(['gpt-a', 'high']);
  await tab.pick('Folder settings');
  expect(sent()).toEqual([{ workSessionsProvider: '' }]);
  expect([tab.text('Sessions started for you: model'), tab.text('Sessions started for you: effort')]).toEqual(['', '']);
});

it('a name being typed for one provider is not kept for another, chosen here or on the computer', async () => {
  held = { ...held, workSessionsProvider: 'claude' };
  const tab = await show();
  await tab.type('Sessions started for you: model', 'opus');
  await tab.type('Reasoning: model', 'qwen');
  held = { ...held, workSessionsProvider: 'codex' };
  await act(async () => {
    await queryClient.invalidateQueries();
  });
  await settle();
  expect([tab.text('Sessions started for you: model'), tab.text('Reasoning: model')]).toEqual(['', 'qwen']);
  await tab.type('Sessions started for you: model', 'gpt-a');
  await tab.pick('Folder settings');
  expect(tab.text('Sessions started for you: model')).toBe('');
  expect(sent()).toEqual([{ workSessionsProvider: '' }]);
});

it('saves a name as it is written, and says why the computer refuses one', async () => {
  const tab = await show();
  await tab.write('Reasoning: model', ' qwen3.5:4b ');
  expect(held.workReasoningModel).toBe('qwen3.5:4b');
  await tab.write('Reasoning: effort', 'high');
  expect(tab.texts()).toContain('The local model takes no effort.');
  expect([held.workReasoningEffort, tab.text('Reasoning: effort')]).toEqual(['', '']);
});

it('the local model is picked among those the computer has, and takes no effort', async () => {
  local = ['small:4b', 'large:9b'];
  const tab = await show();
  await settle();
  await tab.pick('small:4b');
  expect([tab.text('Reasoning: model'), sent()]).toEqual(['small:4b', [{ workReasoningModel: 'small:4b' }]]);
  expect(tab.texts()).not.toContain('High');
});

it("a model and an effort are picked from the computer's lists, and an effort the new model does not take goes", async () => {
  held = { ...held, workSessionsProvider: 'codex' };
  const tab = await show();
  await tab.pick('gpt-a');
  await tab.pick('High');
  expect([tab.text('Sessions started for you: model'), tab.text('Sessions started for you: effort')]).toEqual(['gpt-a', 'high']);
  await tab.pick('gpt-b');
  expect(sent()).toEqual([{ workSessionsModel: 'gpt-a' }, { workSessionsEffort: 'high' }, { workSessionsModel: 'gpt-b' }, { workSessionsEffort: '' }]);
  expect(tab.text('Sessions started for you: effort')).toBe('');
  await tab.write('Sessions started for you: model', 'gpt-of-tomorrow');
  expect(held.workSessionsModel).toBe('gpt-of-tomorrow');
});

it('a computer from before has no such section, and the rest of the tab is there', async () => {
  held = Object.fromEntries(Object.entries(held).filter(([key]) => !key.startsWith('work') || key.startsWith('worktree')));
  const tab = await show();
  expect(tab.texts()).not.toContain('Reasoning');
  expect(tab.texts()).toContain('Let sessions start other sessions');
});
