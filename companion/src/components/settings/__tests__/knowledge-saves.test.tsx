// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText } from '@/activity/testing/press';
import { queryClient } from '@/remote/query';
import { KNOWLEDGE_CONFIG_FIELDS } from '@axiboard/shared/settings-model';
import { KnowledgeSettingsTab } from '../KnowledgeSettingsTab';

const mockRequest = jest.fn<(method: string, params?: unknown[]) => Promise<any>>();

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/components/settings/found', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { SettingRow: View, SettingsScroll: View };
});
jest.mock('@/store/connection', () => ({
  request: (method: string, params?: unknown[]) => mockRequest(method, params),
  useCapability: () => true,
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' } }),
}));

const keys = { auto_watch: 'bool', auto_index_limit: 'count' };
// What the computer holds, and the saves it has not answered yet.
let held: Record<string, string>;
let waiting: (() => void)[];
const sent = () => mockRequest.mock.calls.filter(([method]) => method === 'set-knowledge-config').map(([, params]) => params);

beforeEach(() => {
  held = { auto_watch: 'false', auto_index_limit: '10' };
  waiting = [];
  mockRequest.mockReset();
  mockRequest.mockImplementation((method, params) => {
    if (method === 'get-knowledge-binary') return Promise.resolve({ binary: { found: { ok: true, version: '1', source: 'path', path: '/bin/cbm' } } });
    if (method === 'get-knowledge-config') return Promise.resolve({ values: { ...held }, keys });
    const [key, value] = params as [string, string];
    return new Promise((resolve) =>
      waiting.push(() => {
        held[key] = value;
        resolve({ values: { ...held }, keys });
      }),
    );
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
const answer = async () => {
  await act(async () => {
    waiting.shift()!();
  });
  await settle();
};

async function show() {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => {
    renderer.render(
      <QueryClientProvider client={queryClient}>
        <KnowledgeSettingsTab />
      </QueryClientProvider>,
    );
  });
  // The program's status, then CBM's settings.
  await settle();
  await settle();
  const node = (test: (props: any) => boolean) => renderer.container.queryAll((n) => test(n.props))[0]!.props as any;
  return {
    // A tap on the row asks for the opposite of what it shows.
    toggle: () => pressText(renderer, KNOWLEDGE_CONFIG_FIELDS.find((f) => f.key === 'auto_watch')!.label),
    shown: () => node((p) => p.accessibilityRole === 'switch').accessibilityState.checked,
    type: async (text: string) => {
      const field = () => node((p) => typeof p.onChangeText === 'function');
      await act(async () => {
        field().onFocus();
      });
      await act(async () => {
        field().onChangeText(text);
      });
      await act(async () => {
        field().onSubmitEditing({ nativeEvent: { text } });
      });
    },
  };
}

describe("the saves of Node Knowledge's settings", () => {
  it("sends a switch's second change only after its first is answered", async () => {
    const tab = await show();
    await tab.toggle();
    await tab.toggle();
    expect(sent()).toEqual([['auto_watch', 'true']]);
    expect(tab.shown()).toBe(false);
    await answer();
    expect(sent()).toEqual([
      ['auto_watch', 'true'],
      ['auto_watch', 'false'],
    ]);
    await answer();
    expect(tab.shown()).toBe(false);
    expect(held.auto_watch).toBe('false');
  });

  it("compares a field's second edit with what its first saved", async () => {
    const tab = await show();
    await tab.type('20');
    await tab.type('10');
    expect(sent()).toEqual([['auto_index_limit', '20']]);
    await answer();
    expect(sent()).toEqual([
      ['auto_index_limit', '20'],
      ['auto_index_limit', '10'],
    ]);
    await answer();
    expect(held.auto_index_limit).toBe('10');
  });
});
