// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A plan as the board shows it (views/voice/Board.tsx): each step with who does
// it, what it marks, its sessions with what they do now, and what is not as it
// was in the text before.

import type { VoiceBoard, VoicePlan, VoicePlanStep, VoicePlanWhere } from '../../common/ipc/voice-plan-api';
import { present } from '../../common/present';
import type { PlanContent, PlanStep } from '../manage/plan-content';
import type { PlanView } from '../manage/plan-proposals';
import { neverOf } from './plan-work';

/** What is known of a step besides its text. */
export interface StepsNow {
  isYours: (plan: PlanView, stepId: string) => boolean;
  noteOf: (key: string) => string;
  /** Why the steps that use the screen are the user's; '' when they need not be. */
  whyNoScreen: () => string;
  /** What the user can be shown of a step on the window of its app; null for nothing. */
  whereOf: (stepId: string) => VoicePlanWhere | null;
  /** The sessions of a step that started, by the ids they have now. */
  startedFor: (key: string) => readonly { sessionId: string }[];
  stateOf: (sessionId: string) => string;
}

const sentences = ({ goal, risks, touches, alternatives, questions }: PlanContent): string[] => [goal, ...risks, ...touches, ...alternatives, ...questions];
const without = (all: readonly string[], some: readonly string[]): string[] => all.filter((each) => !some.includes(each));
const textOf = ({ text }: PlanStep): string => text;
/** All that the user reads of a step. */
const saysOf = ({ text, apps, sessions }: PlanStep): string => JSON.stringify([text, apps, sessions.map(({ details }) => details)]);

const noteOn = (plan: PlanView, { apps, sessions }: PlanStep, whyNoScreen: string): string => {
  if (plan.mode === 'do-it' && apps.length) return `${neverOf(apps).length ? 'Axiboard never uses this app.' : whyNoScreen} Do this one yourself, then press Done.`;
  return plan.mode === 'do-it' && !sessions.length ? 'This one is yours. Press Done when it is done.' : '';
};

export function boardPlan(plan: PlanView, before: PlanContent | null, now: StepsNow): VoicePlan {
  const { content } = plan;
  const had = before?.steps.map(saysOf);
  const whyNoScreen = now.whyNoScreen();
  const stepOf = (step: PlanStep, at: number): VoicePlanStep => {
    const { key, state } = present(plan.steps[at], 'the state of a step');
    const isYours = now.isYours(plan, step.id);
    const started = now.startedFor(key);
    return {
      id: step.id,
      text: step.text,
      marks: step.marks,
      apps: step.apps,
      never: neverOf(step.apps),
      state,
      isYours,
      isNew: had !== undefined && !had.includes(saysOf(step)),
      note: now.noteOf(key) || (isYours ? noteOn(plan, step, whyNoScreen) : ''),
      where: isYours ? now.whereOf(step.id) : null,
      sessions: step.sessions.map(({ details }, index) => {
        const sessionId = started[index]?.sessionId ?? null;
        return { details, sessionId, state: sessionId && now.stateOf(sessionId) };
      }),
    };
  };
  const { id, revision, hash, state, mode, answers, expiresAt } = plan;
  const texts = content.steps.map(textOf);
  return {
    id,
    revision,
    hash,
    state,
    mode,
    answers,
    expiresAt,
    whyNoScreen,
    goal: content.goal,
    steps: content.steps.map(stepOf),
    risks: content.risks,
    touches: content.touches,
    alternatives: content.alternatives,
    questions: content.questions,
    added: before ? without(sentences(content), sentences(before)) : [],
    gone: before ? without(before.steps.map(textOf), texts) : [],
  };
}

/** What there is for the user on the board: to wait for, to read or to do. By a name that changes with it; null for nothing. */
export function waitsOn(board: VoiceBoard | null): string | null {
  if (!board) return null;
  const { thinking, problem, plan } = board;
  if (thinking) return `thinking since ${thinking.since}`;
  if (problem) return `problem: ${problem}`;
  if (!plan || plan.state === 'stopped' || plan.state === 'paused') return null;
  if (plan.state !== 'approved') return `${plan.id} ${plan.revision} ${plan.state}`;
  // At work the sessions need nobody, but for a step that is the user's or that failed.
  const theirs = plan.steps.find(({ isYours, state }) => isYours || state === 'failed');
  return theirs ? `${plan.id} ${theirs.id} ${theirs.state}` : null;
}
