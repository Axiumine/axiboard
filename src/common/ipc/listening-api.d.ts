// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { StoredFile } from '../stored-file';

/** 'off': the microphone is closed. How it was opened: with the global shortcut, to wait for the app's name, to dictate in a field, or to try it. */
export type ListeningMode = 'off' | 'command' | 'always' | 'dictation' | 'test';

/** The microphone, as every page is told of it: never a word of what it hears. */
export interface ListeningState {
  mode: ListeningMode;
  /** Audio comes in: what is said from now on is heard. */
  isHearing: boolean;
  /** The engine is loaded. What is said before is heard too, and written later. */
  isReady: boolean;
  isSpeaking: boolean;
  /** The microphone is closed, and the last words are being written. */
  isWriting: boolean;
  /** The app's name was said alone: what is said next is a command. */
  isCalled: boolean;
  /** Axiboard is doing something: what is said can pause it or stop it, without the name, and is no command. */
  isForStop: boolean;
  /** Always listening is on, whoever has the microphone now. */
  isAlwaysOn: boolean;
  /** How loud it is, from 0 to 1, ten times a second at most. */
  level: number;
  /** Why it is not listening, or what went wrong the last time, for the user. */
  problem: string | null;
}

/** What the page that has the microphone is to do. `name`: the device the user chose, '' for the system's own. */
export interface MicrophoneWanted {
  isWanted: boolean;
  name: string;
}

/** The keys that open the microphone from any app. */
export interface VoiceShortcutState {
  /** As the setting has them, '' for none. */
  keys: string;
  /** The system took them. */
  isOn: boolean;
  /** Why they do not work, or may not. */
  problem: string | null;
}

/** An engine that is still to be downloaded; `bytes`: all it takes. */
export interface EngineToDownload {
  id: string;
  name: string;
  bytes: number;
}

/** The dictation of the pages, as Settings › Voice has it. */
export interface DictationChoices {
  /** The pages show its buttons. */
  hasButton: boolean;
  /** A sentence is written as soon as it is said, and not with all the others at the stop. */
  isLive: boolean;
}

export interface ListeningNow {
  state: ListeningState;
  shortcut: VoiceShortcutState;
  /** A dictation opened now would have its engine. Without one the shortcut and always listening are off. */
  hasEngine: boolean;
  /** The engine that the first use of the microphone downloads, as the user chose none; null with an engine, and when one has to be chosen. */
  toDownload: EngineToDownload | null;
  dictation: DictationChoices;
}

/** What a dictation brings to the page that opened it. */
export type DictationEvent = { id: number } &
  /** A sentence to write where the user is. */
  (
    | { type: 'text'; text: string }
    /** One that could not be put in its session, and why: it is the user's to copy. */
    | { type: 'kept'; text: string; why: string }
    /** It is over; `problem`: what stopped it. */
    | { type: 'end'; problem: string | null }
  );

/** `sessionId`: the words go in that session. `isTest`: the try of the settings. `isUntilStop`: no silence ends it. */
export interface DictationRequest {
  sessionId?: string;
  isTest?: boolean;
  isUntilStop?: boolean;
}

/** A speech model, as the settings list it (src/main/speech/service.ts). */
export interface ShownSpeechEngine {
  id: string;
  name: string;
  /** 'partial': some of it is there, from a download that stopped. */
  state: 'missing' | 'partial' | 'waiting' | 'downloading' | 'checking' | 'ready';
  bytes: number;
  totalBytes: number;
  error: { code: string; message: string; needed: number | null; free: number | null } | null;
  /** What there is of it on the disk, without the voice detector. */
  files: StoredFile[];
  /** It is another app's, and is used where that app keeps it. `toDownload`: what is missing to use it, in bytes. */
  sharedBy?: { app: string; toDownload: number };
  /** What else to know before it is used. */
  note?: string;
  license: { name: string; url: string; credit: string; page: string };
  /** Made for a computer like this one. */
  isBest: boolean;
  /** The one for who chose none. */
  isSuggested: boolean;
  /** The one a dictation takes now. */
  isUsed: boolean;
}
/** `detector`: the voice detector every engine needs, once it is here. `prepared`: what macOS made ready of the Core ML models that were used. */
export interface SpeechEngines {
  unavailable: string | null;
  engines: ShownSpeechEngine[];
  detector: StoredFile | null;
  prepared: StoredFile | null;
}

/** Why the page could not open the microphone, or lost it. */
export type MicrophoneLoss = 'denied' | 'missing' | 'unplugged' | 'failed';

/** The part of window.api for the microphone and the speech engines (types.ts has the rest). */
export interface ListeningApi {
  getListening(): Promise<ListeningNow | null>;
  /** Each change of the state. How loud the voice is goes only to the sign of the microphone and to the page of a try. */
  onListeningChanged(callback: (now: ListeningNow) => void): () => void;
  /** As the global shortcut: open for a command, or end the one that is being said. */
  openVoiceCommand(): Promise<void>;
  /** Whoever has it. Always listening goes off, too. */
  closeMicrophone(): Promise<void>;
  /** The id of the dictation, for its events; null when there is no engine. */
  openDictation(request: DictationRequest): Promise<number | null>;
  /** No more audio: the last words still come, then its end. */
  endDictation(id: number): Promise<void>;
  /** What was dictated, in a session: in its Chat, or at the prompt in its terminal. `error`: why it is not there. */
  putDictated(sessionId: string, text: string): Promise<{ error: string | null }>;
  onDictationHeard(callback: (event: DictationEvent) => void): () => void;
  getMicrophoneWanted(): Promise<MicrophoneWanted | null>;
  onMicrophoneWanted(callback: (wanted: MicrophoneWanted) => void): () => void;
  /** Audio at 16 kHz, one channel. */
  sendMicrophoneHeard(samples: Float32Array): void;
  sendMicrophoneLost(why: MicrophoneLoss): void;
  sendMicrophoneDevicesChanged(): void;
  getSpeech(): Promise<SpeechEngines | null>;
  /** Read getSpeech again. */
  onSpeechChanged(callback: () => void): () => void;
  /** Answers when it is over; null for one that is done, or that the user cancelled. */
  downloadSpeechEngine(id: string): Promise<{ error: string | null }>;
  cancelSpeechDownload(id: string): Promise<void>;
  deleteSpeechEngine(id: string): Promise<{ error: string | null }>;
}
