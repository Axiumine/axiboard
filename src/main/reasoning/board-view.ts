// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A plan as the board shows it (views/voice/Board.tsx): each step with who does
// it, what it marks, its sessions with what they do now, and what is not as it
// was in the text before.

import type { VoicePlan, VoicePlanStep } from '../../common/ipc/voice-plan-api';
import { present } from '../../common/present';
import type { PlanContent, PlanStep } from '../manage/plan-content';
import type { PlanView } from '../manage/plan-proposals';
import type { Started } from '../voice/voice-sessions';

/** What is known of a step besides its text. */
export interface StepsNow {
  isYours: (plan: PlanView, stepId: string) => boolean;
  noteOf: (key: string) => string;
  startedFor: (key: string) => readonly Started[];
  stateOf: (sessionId: string) => string;
}

const sentences = ({ goal, risks, touches, alternatives, questions }: PlanContent): string[] => [goal, ...risks, ...touches, ...alternatives, ...questions];
const without = (all: readonly string[], some: readonly string[]): string[] => all.filter(each => !some.includes(each));
/** All that the user reads of a step. */
const saysOf = ({ text, apps, sessions }: PlanStep): string => JSON.stringify([text, apps, sessions.map(({ details }) => details)]);

const noteOn = (plan: PlanView, { apps, sessions }: PlanStep): string => {
  if (plan.mode === 'do-it' && apps.length) return 'Axiboard cannot use the screen yet. Do this one yourself, then press Done.';
  return plan.mode === 'do-it' && !sessions.length ? 'This one is yours. Press Done when it is done.' : '';
};

export function boardPlan(plan: PlanView, before: PlanContent | null, now: StepsNow): VoicePlan {
  const { content } = plan;
  const had = before?.steps.map(saysOf);
  const stepOf = (step: PlanStep, at: number): VoicePlanStep => {
    const { key, state } = present(plan.steps[at], 'the state of a step');
    const isYours = now.isYours(plan, step.id);
    const started = now.startedFor(key);
    return {
      id: step.id, text: step.text, marks: step.marks, apps: step.apps, state, isYours, isNew: had !== undefined && !had.includes(saysOf(step)),
      note: now.noteOf(key) || (isYours ? noteOn(plan, step) : ''),
      sessions: step.sessions.map(({ details }, index) => {
        const sessionId = started[index]?.sessionId ?? null;
        return { details, sessionId, state: sessionId && now.stateOf(sessionId) };
      }),
    };
  };
  const { id, revision, hash, state, mode, answers, expiresAt } = plan;
  const texts = content.steps.map(({ text }) => text);
  return {
    id, revision, hash, state, mode, answers, expiresAt, goal: content.goal, steps: content.steps.map(stepOf),
    risks: content.risks, touches: content.touches, alternatives: content.alternatives, questions: content.questions,
    added: before ? without(sentences(content), sentences(before)) : [], gone: before ? without(before.steps.map(({ text }) => text), texts) : [],
  };
}
