// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Answers, ConfirmationDetail } from './confirmations-api';

/** A session a step starts: all it was approved with, and, once it started, what it does. */
export interface VoicePlanSession {
  details: readonly ConfirmationDetail[];
  sessionId: string | null;
  state: string | null;
}

export interface VoicePlanStep {
  id: string;
  text: string;
  /** What it may do that does not simply come back: 'deletes', 'moves', 'overwrites', 'publishes', or 'unsure'. */
  marks: readonly string[];
  /** The apps whose screen it uses. */
  apps: readonly string[];
  /** Those of its apps that Axiboard never uses, whoever approves it, and why. */
  never: readonly { app: string; why: string }[];
  state: 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
  /** It is the one to do now, and the user does it. */
  isYours: boolean;
  /** The text before did not have it like this. */
  isNew: boolean;
  /** Why it is not done, or what the user should know of it. */
  note: string;
  /** Where the user asked to be guided and does this one now: what they can be shown on the window of its app. */
  where: VoicePlanWhere | null;
  sessions: readonly VoicePlanSession[];
}

/** "Show me where": one look at the window of an app, and a mark at the place of the step. */
export interface VoicePlanWhere {
  /** The apps of the step whose window may be looked at. */
  apps: readonly string[];
  /** Who gets the picture; null when it stays on this computer, with the local model. */
  goesTo: string | null;
  /** Why it cannot be done now; '' when it can. */
  whyNot: string;
  /** The app that is being looked at, or waited for. */
  looking: string | null;
  /** What the user has to do for the look to go on; '' for nothing. */
  waits: string;
  /** What came of the last look. */
  note: string;
}

export interface VoicePlan {
  id: string;
  revision: number;
  hash: string;
  state: 'proposed' | 'approved' | 'paused' | 'done' | 'stopped' | 'withdrawn' | 'expired';
  mode: VoicePlanMode | null;
  answers: Answers;
  expiresAt: number;
  /** Why the steps that use the screen are the user's, as those with an app in `never` always are; '' when the app can do the others. */
  whyNoScreen: string;
  goal: string;
  steps: readonly VoicePlanStep[];
  risks: readonly string[];
  touches: readonly string[];
  alternatives: readonly string[];
  questions: readonly string[];
  /** What the text before did not say, of the goal and of the four lists. */
  added: readonly string[];
  /** The steps that the text before had. */
  gone: readonly string[];
}

export type VoicePlanMode = 'do-it' | 'guide';

export interface VoiceThinker {
  provider: string;
  label: string;
  model: string;
  effort: string;
}

/** A CLI that the user let think about their tasks, with any model and account of it. */
export type AllowedThinker = Pick<VoiceThinker, 'provider' | 'label'>;

/** The board: a task thought through, by whom, and the plan that came of it. */
export interface VoiceBoard {
  /** The task, in the user's words; '' for a plan made while talking. */
  request: string;
  /** Who thinks now, and at what; with `asks`, who will once the user says yes: nothing was sent. */
  thinking: { by: VoiceThinker; at: 'plan' | 'change' | 'explanation'; since: number; asks: boolean } | null;
  /** Who wrote the plan that is shown. */
  by: VoiceThinker | null;
  /** The texts that left the computer for it, to the letter. */
  sent: readonly string[];
  problem: string | null;
  /** The plan came in another language than the task. */
  isInOtherLanguage: boolean;
  /** Who else could think it through: none of them on this computer. */
  others: readonly { provider: string; label: string }[];
  plan: VoicePlan | null;
  /** More words on the plan, or on one step. `isUi`: OpenUI Lang; plain words otherwise. */
  explanation: { step: number | null; source: string; isUi: boolean } | null;
}

export type VoicePlanAct =
  /** `plan` and `stepId`: what the button was on. In another text, or once that step is behind, nothing is done. */
  | { act: 'remove-step' | 'step-done'; plan: Pick<VoicePlan, 'id' | 'revision' | 'hash'>; stepId: string }
  /** The yes to one look at the window of this app. `goesTo`: who gets the picture, as the user read it. */
  | { act: 'show-where'; plan: Pick<VoicePlan, 'id' | 'revision' | 'hash'>; stepId: string; app: string; goesTo: string | null }
  | { act: 'explain'; step: number }
  | { act: 'explain-all' | 'stop' | 'pause' | 'resume' | 'try-again' | 'cancel-thinking' | 'think-again' }
  | { act: 'think-with'; provider: string }
  | { act: 'change'; wanted: string }
  | { act: 'open-session'; sessionId: string };

/** The voice's board, on the computer alone. */
export interface VoicePlanApi {
  getVoiceBoard(): Promise<VoiceBoard | null>;
  onVoiceBoardChanged: (callback: (board: VoiceBoard | null) => void) => () => void;
  /**
   * A page says that all of this text of the plan can be read in it, or no longer: only then does a yes count. With `where`, that
   * is only who gets the picture of one step, as it is written there: only then may "show me where" be said.
   */
  voicePlanInSight(exact: Pick<VoicePlan, 'id' | 'revision' | 'hash'> & { where?: { stepId: string; goesTo: string } }, isInSight: boolean): Promise<void>;
  /** The user's yes to the text they see, and who does it. The answer says why it did not count, or ''. */
  approveVoicePlan(exact: Pick<VoicePlan, 'id' | 'revision' | 'hash'>, mode: VoicePlanMode): Promise<string>;
  /** Anything else the user does with it. The answer says why it was not done, or ''. */
  actOnVoicePlan(act: VoicePlanAct): Promise<string>;
  /** The CLIs that got the user's yes; nothing was sent to any other. */
  getVoiceThinkers(): Promise<AllowedThinker[]>;
  onVoiceThinkersChanged: (callback: (allowed: AllowedThinker[]) => void) => () => void;
  /** The yes taken back: what it thinks of ends, and before the next time the user is asked again. */
  disallowVoiceThinker(provider: string): Promise<void>;
}
