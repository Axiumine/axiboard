// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Crypto from 'expo-crypto';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { DICTATION_MS, DICTATION_RATE } from '@axiboard/shared/dictation';
import { toBase64 } from '@axiboard/shared/remote-protocol';
import { ConnectionError } from '@/remote/client';
import { getDraft, setDraftText } from '@/sessions/drafts';
import { APP_NAME } from '@/shell/words';
import { request } from '@/store/connection';

import { askForMicrophone, openMicrophone } from './microphone';
import { insertSaid, levelOf, MicrophoneRefused, Pieces } from './model';

// Dictation into a session's draft: the microphone of this device, the engine
// of the computer (remote-dictation.ts). One at a time, whatever screens are
// open. The text goes where the cursor is, and stays there: it is never sent,
// and no words in it do anything. The sound is kept nowhere.

/** How many levels are kept, one for each sound of the microphone (about a tenth of a second). */
export const LEVELS = 28;
const PIECE_TIMEOUT_MS = 60_000;
/** For the text, which the first time waits for the engine too; the computer gives up later. */
const TEXT_TIMEOUT_MS = 100_000;
const AWAKE = 'dictation';

export interface DictationProblem {
  text: string;
  /** Only the system's settings can put it right. */
  isRefused: boolean;
}

interface DictationNow {
  /** The session it is for, or whose problem is said. */
  sessionId: string | null;
  phase: 'idle' | 'opening' | 'listening' | 'writing';
  /** How loud the last sounds were, from 0 to 1. */
  levels: readonly number[];
  /** How long the user has spoken. */
  ms: number;
  problem: DictationProblem | null;
}

const IDLE: DictationNow = { sessionId: null, phase: 'idle', levels: [], ms: 0, problem: null };

export const useDictation = create<DictationNow>(() => IDLE);

interface Run {
  id: string;
  sessionId: string;
  pieces: Pieces;
  sent: number;
  samples: number;
  isWriting: boolean;
  /** Closes the microphone, and what goes with it. */
  close: () => void;
}

let run: Run | null = null;

/** Where the cursor is in each session's field. */
const cursors = new Map<string, number>();
export const cursorMoved = (sessionId: string, cursor: number): void => { cursors.set(sessionId, cursor); };

function put(sessionId: string, said: string): void {
  const { text } = getDraft(sessionId);
  const next = insertSaid(text, Math.min(text.length, cursors.get(sessionId) ?? text.length), said);
  setDraftText(sessionId, next.text);
  cursorMoved(sessionId, next.cursor);
}

function problemOf(err: unknown): DictationProblem {
  if (err instanceof MicrophoneRefused) return { isRefused: true, text: `${APP_NAME} may not use the microphone. Allow it in the system's settings.` };
  if (err instanceof ConnectionError) return { isRefused: false, text: 'The connection to the computer was lost, and what you said with it. Try again.' };
  return { isRefused: false, text: err instanceof Error ? err.message : String(err) };
}

/** The end of a dictation: the microphone is closed, and only then does anything else go on. */
function leave(mine: Run, problem: DictationProblem | null = null): void {
  run = null;
  mine.close();
  useDictation.setState({ ...IDLE, problem, sessionId: problem && mine.sessionId });
}

function throwAway(mine: Run, problem: DictationProblem | null = null): void {
  leave(mine, problem);
  request('cancel-dictation', [mine.id]).catch(() => { /* the computer ends it by itself */ });
}

/** The computer refused something, or is gone. */
function failed(mine: Run, err: unknown): void {
  if (run === mine) throwAway(mine, problemOf(err));
}

function send(mine: Run, sound: Int16Array): void {
  const at = mine.sent++;
  request('send-dictation-piece', [mine.id, at, toBase64(new Uint8Array(sound.buffer))], { timeoutMs: PIECE_TIMEOUT_MS })
    .catch((err: unknown) => failed(mine, err));
}

function hear(mine: Run, sound: Int16Array): void {
  if (run !== mine || mine.isWriting) return;
  mine.samples += sound.length;
  for (const piece of mine.pieces.add(sound)) send(mine, piece);
  const ms = mine.samples / DICTATION_RATE * 1000;
  useDictation.setState(({ levels }) => ({ ms, levels: [...levels, levelOf(sound)].slice(-LEVELS) }));
  if (ms >= DICTATION_MS) void finishDictation();
}

/** Opens the microphone for a session's field; the system asks for it the first time. */
export async function startDictation(sessionId: string): Promise<void> {
  if (run) return;
  const mine: Run = { id: Crypto.randomUUID(), sessionId, pieces: new Pieces(), sent: 0, samples: 0, isWriting: false, close: () => {} };
  run = mine;
  useDictation.setState({ ...IDLE, sessionId, phase: 'opening' });
  try {
    await askForMicrophone();
  } catch (err) {
    if (run === mine) leave(mine, problemOf(err));
    return;
  }
  if (run !== mine) return;
  // Only now: Android's question itself takes the app to the background.
  const watching = AppState.addEventListener('change', (state) => { if (state === 'background') void finishDictation(); });
  // A locked phone would end it.
  activateKeepAwakeAsync(AWAKE).catch(() => {});
  mine.close = () => {
    watching.remove();
    deactivateKeepAwake(AWAKE).catch(() => {});
  };
  // Before the microphone: the computer has its engine to load.
  request('start-dictation', [mine.id]).catch((err: unknown) => failed(mine, err));
  try {
    const closeMicrophone = await openMicrophone({ onSound: (sound) => hear(mine, sound), onEnded: () => { if (run === mine) void finishDictation(); } });
    if (run !== mine) { closeMicrophone(); return; }
    const closeRest = mine.close;
    mine.close = () => { closeRest(); closeMicrophone(); };
    useDictation.setState({ phase: 'listening' });
  } catch (err) {
    failed(mine, err);
  }
}

/** Closes the microphone and puts what was said in the field; with nothing said yet, it is cancelled. */
export async function finishDictation(): Promise<void> {
  const mine = run;
  if (!mine || mine.isWriting) return;
  if (!mine.samples) { cancelDictation(); return; }
  mine.isWriting = true;
  mine.close();
  mine.close = () => {};
  useDictation.setState({ phase: 'writing', levels: [] });
  const rest = mine.pieces.rest();
  if (rest.length) send(mine, rest);
  try {
    const { text, isPartial } = await request('finish-dictation', [mine.id, mine.sent], { timeoutMs: TEXT_TIMEOUT_MS });
    if (run !== mine) return;
    const said = text.trim();
    if (said) put(mine.sessionId, said);
    const missing = said ? 'Some of what you said is missing: the computer could not keep up.' : 'No words were heard.';
    leave(mine, isPartial || !said ? { isRefused: false, text: missing } : null);
  } catch (err) {
    failed(mine, err);
  }
}

/** Throws away what was said. */
export function cancelDictation(): void {
  if (run) throwAway(run);
}

export const clearProblem = (): void => { useDictation.setState({ problem: null }); };
