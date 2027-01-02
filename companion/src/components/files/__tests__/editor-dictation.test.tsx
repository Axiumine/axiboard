// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone at the foot of an editor: its page puts what is said at the cursor.
import { act, type Ref } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel } from '@/activity/testing/press';
import { CodeEditor } from '@/components/files/CodeEditor';
import type { MicrophoneListener } from '@/dictation/model';
import { fakeAppState } from '@/overview/testing/app-state';

type Page = { ref: Ref<unknown>; onMessage: (event: { nativeEvent: { data: string } }) => void };
let mockPage: Page['onMessage'];
let mockRan: string[] = [];
let mockMicrophone: MicrophoneListener | null = null;
const mockInject = (script: string) => {
  mockRan.push(script);
};
jest.mock('react-native-webview', () => ({
  WebView: ({ ref, onMessage }: Page) => {
    mockPage = onMessage;
    jest.requireActual<typeof import('react')>('react').useImperativeHandle(ref, () => ({ injectJavaScript: mockInject }));
    return null;
  },
}));
jest.mock('@/editor/editor-html.generated', () => ({ EDITOR_HTML: '' }), { virtual: true });
jest.mock('@/editor/editor-languages.generated', () => ({ EDITOR_LANGUAGES: {} }), { virtual: true });
jest.mock('@/dictation/queries', () => ({ useDictationReady: () => true }));
jest.mock('@/store/connection', () => ({ useConnection: () => 'computer', request: async (method: string) => (method === 'finish-dictation' ? { text: 'buy milk', isPartial: false } : { ok: true }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('@/dictation/microphone', () => ({
  askForMicrophone: async () => {},
  openMicrophone: async (listener: MicrophoneListener) => {
    mockMicrophone = listener;
    return () => {};
  },
}));

let renderer: ReturnType<typeof createRoot>;
const tell = (type: string) => act(async () => mockPage({ nativeEvent: { data: JSON.stringify({ type }) } }));
const show = (editable: boolean) => act(async () => renderer.render(<CodeEditor text="# Notes" filename="note.md" editable={editable} />));
const has = (label: string) => renderer.container.queryAll((node) => node.props.accessibilityLabel === label).length > 0;

beforeEach(() => {
  mockRan = [];
  fakeAppState();
  renderer = createRoot();
});
afterEach(async () => {
  await act(async () => renderer.unmount());
});

describe('dictation in an editor', () => {
  it('has its microphone once the text is there to be written in', async () => {
    await show(true);
    expect(has('Dictate')).toBe(false);
    await tell('ready');
    await tell('loaded');
    expect(has('Dictate')).toBe(true);
    await show(false);
    expect(has('Dictate')).toBe(false);
  });

  it('gives the words to the page, which has the cursor', async () => {
    await show(true);
    await tell('ready');
    await tell('loaded');
    await pressLabel(renderer, 'Dictate');
    await act(async () => mockMicrophone!.onSound(new Int16Array(16_000).fill(9000)));
    await pressLabel(renderer, 'Finish dictating');
    expect(mockRan.at(-1)).toBe('window.ax.insertSaid("buy milk");true;');
  });
});
