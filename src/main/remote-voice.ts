// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice and its board for a paired phone: to look at, and to pause or stop
// the plan that is being carried out. Nothing here approves, changes or goes on
// with one: remote-voice-plan.ts does, for a device that knows how.
//
// What was said or typed never goes to a phone by these, nor what holds it: the task,
// the texts that left the computer, the prompts of the sessions, the text of a
// step that uses the screen. Each field that goes is named here, one by one.
import type { ListeningNow } from '../common/ipc/listening-api';
import type { VoiceTurn } from '../common/ipc/voice-api';
import type { AllowedThinker, VoiceBoard, VoicePlan, VoicePlanStep, VoiceThinker } from '../common/ipc/voice-plan-api';
import type { VoiceBoardDto, VoiceNowDto, VoicePlanDto, VoiceStepDto, VoiceThinkerDto } from '../../shared/src/remote/dto-voice';
import { emit, type Sink } from './broadcast';
import type { PlanProposals } from './manage/plan-proposals';
import { allow, allowEvent } from './remote-api';
import { isString } from './remote-checks';

export interface FarVoiceDeps {
  board: { view(): VoiceBoard | null };
  plans: Pick<PlanProposals, 'current' | 'pause' | 'stop'>;
  turns: () => readonly Turn[];
  onListening: (watcher: (now: ListeningNow) => void) => unknown;
  addSink: (sink: Sink) => unknown;
  /** The CLIs that have the user's yes to think about their tasks. */
  thinkers: { allowed: () => AllowedThinker[]; disallow: (provider: string) => void };
}

/** What the windows are told of, after which the phones may have something new to see. */
const OF_THE_VOICE = new Set(['voice-board-changed', 'voice-turns-changed']);
/** The states in which there is something to pause or stop. A plan that waits for the yes is not: a stop would be the user's no. */
const AT_WORK = new Set<VoicePlan['state']>(['approved', 'paused']);
const NOT_NOW = 'The plan is not as it was. Look at it again.';

const thinkerOf = ({ provider, label, model, effort }: VoiceThinker): VoiceThinkerDto => ({ label, model, effort, isLocal: provider === 'local' });
const stepOf = ({ text, apps, state, isYours }: VoicePlanStep): VoiceStepDto => ({ text: apps.length ? null : text, apps: [...apps], state, isYours });
const planOf = ({ id, state, goal, steps }: VoicePlan): VoicePlanDto => ({ id, state, goal, steps: steps.map(stepOf) });
const boardOf = ({ thinking, by, sent, problem, plan }: VoiceBoard): VoiceBoardDto => ({
  thinking: thinking && { by: thinkerOf(thinking.by), at: thinking.at, asks: thinking.asks },
  by: by && thinkerOf(by),
  sent: sent.length,
  hasProblem: problem !== null,
  plan: plan && planOf(plan),
});

type Turn = Pick<VoiceTurn, 'state' | 'isThinking'>;
/** Somebody thinks. While the user is asked whether it may leave the computer, nobody does. */
const isThinking = (board: VoiceBoard | null, turn: Turn | undefined): boolean => turn?.isThinking === true || board?.thinking?.asks === false;
const isAtWork = (board: VoiceBoard | null, turn: Turn | undefined): boolean => turn?.state === 'working' || (board?.plan?.steps ?? []).some(({ state }) => state === 'running');

function doingOf(board: VoiceBoard | null, turn: Turn | undefined): VoiceNowDto['doing'] {
  if (isThinking(board, turn)) return 'thinking';
  return isAtWork(board, turn) ? 'working' : null;
}

/** Let the paired devices look at the voice, and pause or stop its plan. */
export function offerVoice({ board, plans, turns, onListening, addSink, thinkers }: FarVoiceDeps): void {
  let isListening = false;
  const now = (): VoiceNowDto => {
    const view = board.view();
    return { isListening, doing: doingOf(view, turns().at(-1)), board: view && boardOf(view) };
  };

  // The microphone tells of itself ten times a second, and a page of a turn at every word: only what a phone would see otherwise is told.
  let told = JSON.stringify(now());
  const tell = (): void => {
    const next = JSON.stringify(now());
    if (next === told) return;
    told = next;
    emit('voice-changed');
  };
  addSink((channel) => {
    if (OF_THE_VOICE.has(channel)) tell();
  });
  onListening(({ state: { isHearing } }) => {
    if (isHearing === isListening) return;
    isListening = isHearing;
    tell();
  });

  /** For the plan the phone shows, while it is being carried out. */
  const allowForPlan = (method: string, act: () => boolean): void => {
    allow(method, [isString(64)], {
      local: true,
      run: (_client: unknown, id: string): { error: string | null } => {
        const plan = plans.current();
        return { error: plan?.id === id && AT_WORK.has(plan.state) && act() ? null : NOT_NOW };
      },
    });
  };
  allow('get-voice', [], { local: true, run: now });
  allowForPlan('pause-voice-plan', () => plans.pause());
  allowForPlan('stop-voice-plan', () => plans.stop());
  // A yes is given when one is asked for; it is taken back from any device.
  allow('get-voice-thinkers', [], { local: true, run: (): AllowedThinker[] => thinkers.allowed().map(({ provider, label }) => ({ provider, label })) });
  allow('disallow-voice-thinker', [isString(64)], {
    local: true,
    run: (_client: unknown, provider: string): AllowedThinker[] => {
      thinkers.disallow(provider);
      return thinkers.allowed().map((one) => ({ provider: one.provider, label: one.label }));
    },
  });
}

allowEvent('voice-changed');
