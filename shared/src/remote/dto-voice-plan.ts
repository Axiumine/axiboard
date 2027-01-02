// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The whole board of the voice for a paired device, to read, approve and change
// (src/main/remote-voice-plan.ts). It holds what was said and what a step is to
// write, which get-voice (dto-voice.ts) leaves out for an older device.

import type { VoiceThinkerDto } from './dto-voice';

/** One text of a plan: a yes is for it alone. */
export interface VoicePlanExact {
  id: string;
  revision: number;
  hash: string;
}

export interface VoiceWholeStep {
  id: string;
  text: string;
  /** What it may do that does not simply come back: 'deletes', 'moves', 'overwrites', 'publishes', or 'unsure'. */
  marks: string[];
  /** The apps whose screen it uses. */
  apps: string[];
  /** Those of its apps that Axiboard never uses, and why. */
  never: { app: string; why: string }[];
  state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
  /** It is the one to do now, and the user does it, at the computer. */
  isYours: boolean;
  /** The text before did not have it like this. */
  isNew: boolean;
  /** Why it is not done, or what the user should know of it. */
  note: string;
  /** The sessions it starts: all each was approved with and, once it started, its id and what it does. */
  sessions: { details: { label: string; value: string }[]; sessionId: string | null; state: string | null }[];
}

export interface VoiceWholePlan extends VoicePlanExact {
  state: 'proposed' | 'approved' | 'paused' | 'done' | 'stopped' | 'withdrawn' | 'expired';
  /** Who does the steps; null until it is approved. */
  mode: 'do-it' | 'guide' | null;
  expiresAt: number;
  /** Why the steps that use the screen are the user's; '' when the computer can do them. */
  whyNoScreen: string;
  goal: string;
  steps: VoiceWholeStep[];
  risks: string[];
  touches: string[];
  alternatives: string[];
  questions: string[];
  /** What the text before did not say, and the steps that it had. */
  added: string[];
  gone: string[];
}

export interface VoiceWholeBoard {
  /** The task, in the user's words; '' for a plan made while talking. */
  request: string;
  /** Who thinks now, and at what; with `asks`, who will once the user says yes: nothing was sent. */
  thinking: { by: VoiceThinkerDto; at: 'plan' | 'change' | 'explanation'; asks: boolean } | null;
  by: VoiceThinkerDto | null;
  /** How many texts left the computer for it. */
  sent: number;
  problem: string | null;
  /** Who else could think it through. */
  others: { provider: string; label: string }[];
  plan: VoiceWholePlan | null;
  /** More words on the plan, or on one step. `isUi`: OpenUI Lang; plain words otherwise. */
  explanation: { step: number | null; source: string; isUi: boolean } | null;
}

/** What a device does with the plan it shows. The rest, as a look at where a step is, is done at the computer. */
export type VoicePlanRemoteAct =
  { act: 'remove-step' | 'step-done'; plan: VoicePlanExact; stepId: string } | { act: 'explain'; step: number } | { act: 'explain-all' | 'stop' | 'pause' | 'resume' | 'try-again' | 'cancel-thinking' | 'think-again' } | { act: 'think-with'; provider: string } | { act: 'change'; wanted: string };
