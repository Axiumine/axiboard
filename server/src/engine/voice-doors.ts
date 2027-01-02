// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The channels of the voice, of its speech engines, of its local model and of who may think for it. The window's
// handlers refuse a caller with no page, so the engine's door for this terminal answers them
// (src/main/app/voice-computer.ts). What comes is checked as those handlers check it: a second window sends it over a
// socket.
import { isRecord } from '@axiboard/shared/is-record';
import type { ComputerMethod } from '../link/computer-methods';
import type { ComputerVoice, ShownPlan } from './desktop.cjs';

type Door = (voice: ComputerVoice, params: readonly unknown[]) => unknown;

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const numberOf = (value: unknown): number => (typeof value === 'number' ? value : 0);

function shownPlanOf(value: unknown): ShownPlan {
  const { id, revision, hash } = isRecord(value) ? value : {};
  return { id: textOf(id), revision: numberOf(revision), hash: textOf(hash) };
}

const NOT_DONE = 'It was not done.';

const talk: readonly (readonly [ComputerMethod, Door])[] = [
  ['get-voice-turns', (voice) => voice.turns()],
  ['say-to-voice', (voice, [said, startedAt]) => voice.say(textOf(said), numberOf(startedAt))],
  ['pick-for-voice', (voice, [turn, place]) => voice.pick(numberOf(turn), numberOf(place))],
  ['voice-list-in-sight', (voice, [turn, isInSight]) => voice.listInSight(numberOf(turn), isInSight === true)],
  ['stop-voice-thinking', (voice) => voice.stopThinking()],
  ['answer-app-command', (voice, [id, isDone]) => voice.answerCommand(numberOf(id), isDone)],
];

const plan: readonly (readonly [ComputerMethod, Door])[] = [
  ['get-voice-board', (voice) => voice.board()],
  ['voice-plan-in-sight', (voice, [exact, isInSight]) => voice.planInSight(shownPlanOf(exact), isInSight === true)],
  ['approve-voice-plan', (voice, [exact, mode]) => (mode === 'do-it' || mode === 'guide' ? voice.approve(shownPlanOf(exact), mode) : NOT_DONE)],
  ['act-on-voice-plan', (voice, [act]) => voice.act(act)],
  ['get-voice-thinkers', (voice) => voice.thinkers()],
  ['disallow-voice-thinker', (voice, [provider]) => voice.disallow(textOf(provider))],
];

const settings: readonly (readonly [ComputerMethod, Door])[] = [
  ['get-speech', (voice) => voice.speech()],
  ['download-speech-engine', (voice, [id]) => voice.downloadEngine(textOf(id))],
  ['cancel-speech-download', (voice, [id]) => voice.cancelDownload(textOf(id))],
  ['delete-speech-engine', (voice, [id]) => voice.deleteEngine(textOf(id))],
  ['use-speech-engine', (voice, [id]) => voice.useEngine(textOf(id))],
  ['get-local-model', (voice) => voice.localModel()],
  ['download-local-model', (voice, [name]) => voice.downloadModel(textOf(name))],
  ['cancel-local-model-download', (voice) => voice.cancelModelDownload()],
  ['try-local-model', (voice) => voice.tryModel()],
];

/** By channel: what the door answers to its parameters. */
export const VOICE_DOORS: readonly (readonly [ComputerMethod, Door])[] = [...talk, ...plan, ...settings];
