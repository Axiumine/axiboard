// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { VoiceBoardDto, VoiceNowDto, VoicePlanDto, VoiceStepDto, VoiceThinkerDto } from '@axiboard/shared/remote/dto-voice';

// The words of the voice's board on a device: the computer's own
// (views/voice/board), where what is to be done is done there.

const DOING = { thinking: 'Thinking', working: 'At work' } as const;

/** What the voice is at. */
export function voiceText({ isListening, doing }: VoiceNowDto): string {
  const now = [isListening ? 'Listening' : '', doing ? DOING[doing] : ''].filter(Boolean);
  return now.length ? now.join(' · ') : 'Off';
}

export const PLAN_TEXT: Readonly<Record<VoicePlanDto['state'], string>> = {
  proposed: 'It waits for your yes, at the computer.',
  approved: 'It is being carried out. Stop ends the plan: the sessions it started stay at work.',
  paused: 'It is paused, and goes on from the computer. The sessions that have started go on to their end, and nothing else begins.',
  done: 'The plan is done.',
  stopped: 'The plan was stopped. The sessions it started are as they were.',
  withdrawn: 'The plan was taken away.',
  expired: 'Nobody answered for half an hour, so this plan can no longer be approved.',
};

const STEP_TEXT: Readonly<Record<VoiceStepDto['state'], string>> = { waiting: '', running: 'At work', done: 'Done', failed: 'Not done: see why at the computer', stopped: 'Stopped' };

/** How far a step is; '' for one whose turn has not come. */
export const stepState = ({ state, isYours }: VoiceStepDto): string => (isYours && state !== 'failed' ? 'Yours to do, at the computer' : STEP_TEXT[state]);
/** What a step does. The text of one that uses the screen stays on the computer. */
export const stepText = ({ text, apps }: VoiceStepDto): string => text ?? `Uses the screen of ${apps.join(', ')}`;

const AT = { plan: 'is thinking the task through', change: 'is writing the plan again', explanation: 'is explaining' } as const;

export function thinkingText({ by, at, asks }: NonNullable<VoiceBoardDto['thinking']>, isHere = false): string {
  return asks ? `Nothing has left the computer: ${by.label} waits for your yes${isHere ? '' : ' there'}.` : `${by.label} ${AT[at]}…`;
}

const withModel = ({ model, effort }: VoiceThinkerDto): string => {
  const how = [model, effort].filter(Boolean).join(', ');
  return how && ` (${how})`;
};

export function whoWrote(by: VoiceThinkerDto | null): string {
  if (!by) return 'Made while you talked, by the local model.';
  return `Thought through by ${by.isLocal ? 'the local model' : by.label}${withModel(by)}.`;
}

/** They are read at the computer: they are long, and hold what was said. */
export function sentText(sent: number): string {
  if (!sent) return 'Nothing left the computer for it.';
  return sent === 1 ? 'One text left the computer for it: read it there.' : `${sent} texts left the computer for it: read them there.`;
}

/** Said under every screen while a plan is open or somebody thinks; null when there is nothing to tell. `isHere`: what waits is answered on this device too. */
export function barText(board: VoiceBoardDto | null, isHere = false): string | null {
  const yes = isHere ? 'your yes' : 'your yes, at the computer';
  if (board?.thinking) return board.thinking.asks ? `The voice waits for ${yes}` : 'The voice is thinking';
  const plan = board?.plan;
  if (plan?.state === 'proposed') return `A plan waits for ${yes}`;
  if (plan?.state === 'paused') return 'The plan is paused';
  if (plan?.state !== 'approved') return null;
  return plan.steps.some(({ isYours }) => isYours) ? 'A step of the plan is yours to do' : 'A plan is being carried out';
}
