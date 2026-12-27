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

import { backInFront, NOT_IN_FRONT } from './in-front';
import { askForMicrophone, openMicrophone } from './microphone';
import { cursorAfter, insertSaid, levelOf, MicrophoneRefused, Pieces } from './model';

// Dictation into a session's draft: the microphone of this device, the engine
// of the computer (remote-dictation.ts). One at a time, whatever screens are
// open. The text goes where the cursor is, and stays there: it is never sent,
// and no words in it do anything. The sound is kept nowhere. The settings' try
// (VoiceTry) is one too, whose text goes into no draft.

/** How many levels are kept, one for each sound of the microphone (about a tenth of a second). */
export const LEVELS = 28;
const PIECE_TIMEOUT_MS = 60_000;
/** For the text, which the first time waits for the engine too; the computer gives up later. */
const TEXT_TIMEOUT_MS = 100_000;
const AWAKE = 'dictation';
/** An open microphone is never without sound for so long: a call, an alarm or another app took it, and not every system says so. */
const SILENT_MS = 4000;
const WATCH_MS = 1000;

export interface DictationProblem {
  text: string;
  /** Only the system's settings can put it right. */
  isRefused: boolean;
}

interface DictationNow {
  /** The session it is for, or whose problem is said; a try has a name of its own. */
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
  take: (said: string) => void;
  pieces: Pieces;
  sent: number;
  samples: number;
  /** When it last gave a sound. */
  heardAt: number;
  isWriting: boolean;
  /** Closes the microphone, and what goes with it. */
  close: () => void;
}

let run: Run | null = null;

/** Where the cursor is in each session's field. */
const cursors = new Map<string, number>();
export const cursorMoved = (sessionId: string, cursor: number): void => {
  cursors.set(sessionId, cursor);
};
const cursorIn = (sessionId: string, text: string): number => Math.min(text.length, cursors.get(sessionId) ?? text.length);

/** Put a text in a session's field in place of what is there: a command that was picked, a draft that was improved. */
export function replaceDraft(sessionId: string, text: string): void {
  const before = getDraft(sessionId).text;
  setDraftText(sessionId, text);
  cursorMoved(sessionId, cursorAfter(before, cursorIn(sessionId, before), text));
}

function put(sessionId: string, said: string): void {
  const { text } = getDraft(sessionId);
  const next = insertSaid(text, cursorIn(sessionId, text), said);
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
  request('cancel-dictation', [mine.id]).catch(() => {
    /* the computer ends it by itself */
  });
}

/** The computer refused something, or is gone. */
function failed(mine: Run, err: unknown): void {
  if (run === mine) throwAway(mine, problemOf(err));
}

function send(mine: Run, sound: Int16Array): void {
  const at = mine.sent++;
  request('send-dictation-piece', [mine.id, at, toBase64(new Uint8Array(sound.buffer))], { timeoutMs: PIECE_TIMEOUT_MS }).catch((err: unknown) => failed(mine, err));
}

function hear(mine: Run, sound: Int16Array): void {
  if (run !== mine || mine.isWriting) return;
  mine.samples += sound.length;
  mine.heardAt = Date.now();
  for (const piece of mine.pieces.add(sound)) send(mine, piece);
  const ms = (mine.samples / DICTATION_RATE) * 1000;
  useDictation.setState(({ levels }) => ({ ms, levels: [...levels, levelOf(sound)].slice(-LEVELS) }));
  if (ms >= DICTATION_MS) void finishDictation();
}

/** Looks after an open microphone by the clock: its own sounds say neither that they stopped nor how late they are. */
function watch(mine: Run): () => void {
  const openedAt = (mine.heardAt = Date.now());
  const watching = setInterval(() => {
    const now = Date.now();
    const isSilent = now - mine.heardAt > SILENT_MS;
    if (isSilent && !mine.samples) throwAway(mine, { isRefused: false, text: 'No sound comes from the microphone: another app may be using it.' });
    else if (isSilent || now - openedAt >= DICTATION_MS) void finishDictation();
  }, WATCH_MS);
  return () => clearInterval(watching);
}

/** Opens the microphone for a session's field, or for what `take` does with the text; the system asks for it the first time. */
export async function startDictation(sessionId: string, take = (said: string) => put(sessionId, said)): Promise<void> {
  if (run) return;
  const mine: Run = { id: Crypto.randomUUID(), sessionId, take, pieces: new Pieces(), sent: 0, samples: 0, heardAt: 0, isWriting: false, close: () => {} };
  run = mine;
  useDictation.setState({ ...IDLE, sessionId, phase: 'opening' });
  try {
    await askForMicrophone();
    if (!(await backInFront())) throw new Error(NOT_IN_FRONT);
  } catch (err) {
    if (run === mine) leave(mine, problemOf(err));
    return;
  }
  if (run !== mine) return;
  // Only now: Android's question itself takes the app to the background.
  const watching = AppState.addEventListener('change', (state) => {
    if (state === 'background') void finishDictation();
  });
  // A locked phone would end it.
  activateKeepAwakeAsync(AWAKE).catch(() => {});
  mine.close = () => {
    watching.remove();
    deactivateKeepAwake(AWAKE).catch(() => {});
  };
  // Before the microphone: the computer has its engine to load.
  request('start-dictation', [mine.id]).catch((err: unknown) => failed(mine, err));
  try {
    const closeMicrophone = await openMicrophone({
      onSound: (sound) => hear(mine, sound),
      onEnded: () => {
        if (run === mine) void finishDictation();
      },
    });
    // Cancelled, or finished with what was heard already.
    if (run !== mine || mine.isWriting) {
      closeMicrophone();
      return;
    }
    const closeRest = mine.close;
    const stopWatching = watch(mine);
    mine.close = () => {
      stopWatching();
      closeRest();
      closeMicrophone();
    };
    useDictation.setState({ phase: 'listening' });
  } catch (err) {
    failed(mine, err);
  }
}

/** Closes the microphone and puts what was said in the field; with nothing said yet, it is cancelled. */
export async function finishDictation(): Promise<void> {
  const mine = run;
  if (!mine || mine.isWriting) return;
  if (!mine.samples) {
    cancelDictation();
    return;
  }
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
    if (said) mine.take(said);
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

export const clearProblem = (): void => {
  useDictation.setState({ problem: null });
};
