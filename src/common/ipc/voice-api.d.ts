// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { AppCommandDone, AskedAppCommand } from '../shortcuts/app-commands';

/**
 * A line of a card. `text`: the app's words. `name`: the name after them, which
 * others may have written, and is set apart from them. `at`: when it was used
 * last, where nothing else tells two apart. `opens`: a file by its path, or a
 * page, which a click opens as the app does.
 */
export interface VoiceCardRow {
  text: string;
  name?: string;
  detail?: string;
  at?: number;
  opens?: { path: string } | { url: string };
}
export interface VoiceCard {
  title: string;
  rows: VoiceCardRow[];
  /** Its lines are numbered, and the user says or clicks which one is meant. */
  isChoice: boolean;
}

/** Something said or typed to the voice, and what came of it. It is kept in memory alone, for the panel. */
export interface VoiceTurn {
  id: number;
  said: string;
  /** What it was taken for; '' while nobody knows, or when it was not understood. */
  action: string;
  /** The name of what it is done on, after `action`: others may have written it. '' with none. */
  name: string;
  outcome: string;
  /** 'asks': the user is to choose, or to answer. 'unknown': it was not understood, and nothing was done. */
  state: 'working' | 'done' | 'asks' | 'failed' | 'unknown';
  /** The local model is at work on it, and can be stopped. */
  isThinking?: boolean;
  card: VoiceCard | null;
}

/** The part of window.api for the voice (src/main/app/voice-wiring.ts; types.ts has the rest). */
export interface VoiceApi {
  /** The window is asked to do one of the harmless commands of the app: answer with answerAppCommand. */
  onAppCommandAsked(callback: (id: number, command: AskedAppCommand) => void): () => void;
  /** `isDone` is false when there was nothing here to do it on. */
  answerAppCommand(id: number, isDone: AppCommandDone): void;
  /** The window of the voice, with the keyboard in its field. */
  openVoiceWindow(): Promise<void>;
  /** The last things said or typed, the newest last. */
  getVoiceTurns(): Promise<VoiceTurn[]>;
  /** What was typed, begun at `startedAt`: an answer that began before what it answers was there counts for nothing. Over when it is done, or the user is asked. */
  sayToVoice(text: string, startedAt: number): Promise<void>;
  /** The line that was clicked in the list of a turn, from 1. */
  pickForVoice(turn: number, place: number): Promise<void>;
  /** All of the list of a turn is in sight, or not any more: a number that is said counts only while it is. */
  voiceListInSight(turn: number, isInSight: boolean): Promise<void>;
  /** The local model leaves the command it is at. What it has done already stays done. */
  stopVoiceThinking(): Promise<void>;
  onVoiceTurnsChanged: (callback: (turns: VoiceTurn[]) => void) => () => void;
}
