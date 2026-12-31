// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice of the main process as a page sees it, made up: the engines, the
// microphone's state and the dictations, with `tell` to say what happens.
import { vi } from 'vitest';
import type { LocalModelState, ModelTry } from '../src/common/ipc/local-model-api';
import type { DictationEvent, DictationRequest, ListeningNow, ListeningState, ShownSpeechEngine, SpeechEngines } from '../src/common/ipc/listening-api';

export const OFF: ListeningState = { mode: 'off', isHearing: false, isReady: false, isSpeaking: false, isWriting: false, isCalled: false, isForStop: false, isAlwaysOn: false, level: 0, problem: null };

export const engine = (id: string, more: Partial<ShownSpeechEngine> = {}): ShownSpeechEngine => ({
  id,
  name: `Engine ${id}`,
  state: 'missing',
  bytes: 0,
  totalBytes: 2_000_000_000,
  error: null,
  files: [],
  isBest: false,
  isSuggested: false,
  isUsed: false,
  license: { name: 'Apache-2.0', url: 'https://example.com/license', credit: `Engine ${id} by its makers`, page: `https://example.com/${id}` },
  ...more,
});

/** Those who listen to one kind of news. */
function news<T>(): { on: (listener: (value: T) => void) => () => void; tell: (value: T) => void; count: () => number } {
  const listeners = new Set<(value: T) => void>();
  return {
    on: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    tell: (value) => {
      for (const listener of [...listeners]) listener(value);
    },
    count: () => listeners.size,
  };
}

export function fakeVoiceApi() {
  const [listening, speech, heard, settings, model] = [news<ListeningNow>(), news<undefined>(), news<DictationEvent>(), news<{ settings: Record<string, unknown> }>(), news<LocalModelState>()];
  const now: ListeningNow = { state: { ...OFF }, shortcut: { keys: '', isOn: false, problem: null }, hasEngine: true, toDownload: null, dictation: { hasButton: true, isLive: false } };
  const engines: SpeechEngines = { unavailable: null, engines: [], detector: null, prepared: null };
  const models: LocalModelState = { isRunning: true, chosen: '', models: [], download: null, problem: null };
  let last = 0;
  return {
    now,
    engines,
    models,
    listening,
    speech,
    heard,
    settings,
    model,
    api: {
      getLocalModel: vi.fn((): Promise<LocalModelState | null> => Promise.resolve(structuredClone(models))),
      onLocalModelChanged: model.on,
      downloadLocalModel: vi.fn<(name: string) => Promise<void>>(() => Promise.resolve()),
      cancelLocalModelDownload: vi.fn(() => Promise.resolve()),
      tryLocalModel: vi.fn((): Promise<ModelTry | null> => Promise.resolve({ ok: true, said: 'Open the settings', ms: 840 })),
      getListening: vi.fn((): Promise<ListeningNow | null> => Promise.resolve(structuredClone(now))),
      onListeningChanged: listening.on,
      openVoiceCommand: vi.fn(() => Promise.resolve()),
      closeMicrophone: vi.fn(() => Promise.resolve()),
      openDictation: vi.fn<(request: DictationRequest) => Promise<number | null>>(() => Promise.resolve(++last)),
      endDictation: vi.fn<(id: number) => Promise<void>>(() => Promise.resolve()),
      putDictated: vi.fn<(sessionId: string, text: string) => Promise<{ error: string | null }>>(() => Promise.resolve({ error: null })),
      writeClipboard: vi.fn<(text: string) => Promise<void>>(() => Promise.resolve()),
      onDictationHeard: heard.on,
      getSpeech: vi.fn((): Promise<SpeechEngines | null> => Promise.resolve(structuredClone(engines))),
      onSpeechChanged: (listener: () => void) => speech.on(listener),
      downloadSpeechEngine: vi.fn<(id: string) => Promise<{ error: string | null }>>(() => Promise.resolve({ error: null })),
      cancelSpeechDownload: vi.fn<(id: string) => Promise<void>>(() => Promise.resolve()),
      deleteSpeechEngine: vi.fn<(id: string) => Promise<{ error: string | null }>>(() => Promise.resolve({ error: null })),
      onGlobalSettingsChanged: settings.on,
      patchSetting: vi.fn((_key: string, patch: Record<string, unknown>): Promise<{ ok: boolean; error?: string; settings: Record<string, unknown> }> => Promise.resolve({ ok: true, settings: patch })),
      pauseShortcuts: vi.fn(),
      revealFile: vi.fn<(path?: unknown) => Promise<{ ok?: boolean; error?: string }>>(() => Promise.resolve({ ok: true })),
      openExternal: vi.fn<(url: string) => Promise<void>>(() => Promise.resolve()),
    },
  };
}
