// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** 'off': the microphone is closed. How it was opened: with the global shortcut, to wait for the app's name, to dictate in a field, or to try it. */
export type ListeningMode = 'off' | 'command' | 'always' | 'dictation' | 'test';

/** The microphone, as every page is told of it: never a word of what it hears. */
export interface ListeningState {
  mode: ListeningMode;
  /** The engine is loaded. What is said before is heard too, and written later. */
  isReady: boolean;
  isSpeaking: boolean;
  /** The microphone is closed, and the last words are being written. */
  isWriting: boolean;
  /** The app's name was said alone: what is said next is a command. */
  isCalled: boolean;
  /** How loud it is, from 0 to 1, ten times a second at most. */
  level: number;
  /** Why it is not listening, or what went wrong the last time, for the user. */
  problem: string | null;
}

/** What the page that has the microphone is to do. `name`: the device the user chose, '' for the system's own. */
export interface MicrophoneWanted { isWanted: boolean; name: string }

/** The keys that open the microphone from any app. */
export interface VoiceShortcutState {
  /** As the setting has them, '' for none. */
  keys: string;
  /** The system took them. */
  isOn: boolean;
  /** Why they do not work, or may not. */
  problem: string | null;
}

export interface ListeningNow {
  state: ListeningState;
  shortcut: VoiceShortcutState;
  /** A dictation opened now would have its engine. Without one the shortcut and always listening are off. */
  hasEngine: boolean;
}

/** What a dictation brings to the page that opened it. */
export type DictationEvent = { id: number } & (
  /** A sentence to write where the user is. */
  | { type: 'text'; text: string }
  /** One that could not be put in its session, and why: it is the user's to copy. */
  | { type: 'kept'; text: string; why: string }
  /** It is over; `problem`: what stopped it. */
  | { type: 'end'; problem: string | null }
);

/** `sessionId`: the words go in that session. `isTest`: the try of the settings. */
export interface DictationRequest { sessionId?: string; isTest?: boolean }

/** A speech model, as the settings list it (src/main/speech/service.ts). */
export interface ShownSpeechEngine {
  id: string;
  name: string;
  /** 'partial': some of it is there, from a download that stopped. */
  state: 'missing' | 'partial' | 'waiting' | 'downloading' | 'checking' | 'ready';
  bytes: number;
  totalBytes: number;
  error: { code: string; message: string; needed: number | null; free: number | null } | null;
  license: { name: string; url: string; credit: string; page: string };
  /** Made for a computer like this one. */
  isBest: boolean;
  /** The one a dictation takes now. */
  isUsed: boolean;
}
export interface SpeechEngines { unavailable: string | null; engines: ShownSpeechEngine[] }
