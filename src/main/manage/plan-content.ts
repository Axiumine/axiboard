// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a plan the user is asked to approve says: what for, step by step, with
// its risks, what it touches, the other ways and what is still to be asked. A
// step names the apps it uses and the sessions it starts. It is written by a
// model, and read here with hard limits: what is kept is what the user sees,
// character by character, and nothing can change it any more.

import { createHash } from 'node:crypto';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import { refuse } from '../session-control-messages';
import { readArguments } from '../session-control-tools';
import type { Cli } from '../session-control-types';
import { choice, schema, text, type Tool, type ToolProperty } from '../tool-schema';
import { visible } from './confirm-text';
import { KINDS, risksOf, type Kind, type StepRisk } from './step-risk';

/** A session a step starts, as the model names it. */
export interface SessionToStart {
  project: string;
  cli?: Cli;
  model?: string;
  effort?: string;
  prompt: string;
}

/** The same, with where it would run and with what (asked-start.ts): the user approves this too, and it must still be so when it starts. */
export interface PlannedSession extends SessionToStart {
  details: readonly ConfirmationDetail[];
  seal: string;
}

export interface PlanStep<S = PlannedSession> {
  /** Kept when the steps before it are taken out. */
  id: string;
  text: string;
  /** The apps whose screen it uses, by name. */
  apps: readonly string[];
  sessions: readonly S[];
  /** What it may do that does not simply come back (step-risk.ts). */
  marks: readonly StepRisk[];
}

export interface PlanContent {
  goal: string;
  steps: readonly PlanStep[];
  risks: readonly string[];
  touches: readonly string[];
  alternatives: readonly string[];
  questions: readonly string[];
}

/** What the model sends. */
interface PlanArguments {
  goal: string;
  steps: { text: string; does?: Kind[] | null; apps?: string[] | null; sessions?: SessionToStart[] | null }[];
  risks?: string[];
  touches?: string[];
  alternatives?: string[];
  questions?: string[];
}

const SENTENCE = { minLength: 1, maxLength: 400, pattern: '\\S' };
const sentences = (description: string): ToolProperty => ({ type: 'array', description, minItems: 0, maxItems: 8, items: text('One sentence.', SENTENCE) });

const SESSION: ToolProperty = {
  ...schema(
    {
      project: text('The project it works in, by its name or its id.', { minLength: 1, maxLength: 200 }),
      cli: choice('Which CLI runs it. If left out, the one the user chose in Settings.', ['claude', 'codex', 'opencode']),
      model: text('The model, as its CLI names it. If left out, the one the user chose.', { minLength: 1, maxLength: 200 }),
      effort: text('How hard the model thinks, as its CLI names it.', { minLength: 1, maxLength: 64 }),
      prompt: text('What the session must do. It sees nothing of this conversation, so include everything it needs.', { minLength: 1, maxLength: 20000, pattern: '\\S' }),
    },
    ['project', 'prompt'],
  ),
  description: 'One session.',
};
const STEP: ToolProperty = {
  ...schema(
    {
      text: text('What the step does, in one sentence.', SENTENCE),
      does: {
        type: 'array',
        minItems: 0,
        maxItems: KINDS.length,
        items: choice('One kind.', [...KINDS]),
        description: 'Everything it does, its sessions too: "reads" only looks, "adds" makes something new; "deletes", "moves", "overwrites" and "publishes" (sends, uploads, pushes, pays) may not come back.',
      },
      apps: { type: 'array', description: 'The apps whose screen it uses, by name. No other app may be used.', minItems: 0, maxItems: 5, items: text("An app's name.", { minLength: 1, maxLength: 80, pattern: '\\S' }) },
      sessions: { type: 'array', description: 'The sessions it starts. No other session is started.', minItems: 0, maxItems: 3, items: SESSION },
    },
    ['text'],
  ),
  description: 'One step.',
};

/** Limits and words together: the tool a model is given, and what its call is checked against. */
export const PLAN_TOOL: Tool = {
  name: 'propose_plan',
  description: 'Put a plan in front of the user, to approve, change or refuse. Nothing of it is done before they approve it, and then only what it says.',
  inputSchema: schema(
    {
      goal: text('What the user gets, in one sentence.', SENTENCE),
      steps: { type: 'array', description: 'The steps, in the order they are done.', minItems: 1, maxItems: 12, items: STEP },
      risks: sentences('What may go wrong, or cannot be taken back.'),
      touches: sentences('The files, projects, accounts and services it changes.'),
      alternatives: sentences('Other ways to get there, and why not those.'),
      questions: sentences('What only the user can say.'),
    },
    ['goal', 'steps'],
  ),
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};

/** On one line, with nothing in it that would not be seen. */
const line = (value: string): string => visible(value.replace(/\s+/g, ' ').trim());
const lines = (values: readonly string[] = []): string[] => values.map(line);

function freeze(value: unknown): void {
  if (typeof value !== 'object' || value === null) return;
  const parts: unknown[] = Object.values(Object.freeze(value));
  parts.forEach(freeze);
}
function frozen<T>(value: T): T {
  freeze(value);
  return value;
}

/** Without what was left out, which some models send as null. */
const session = ({ project, cli, model, effort, prompt }: SessionToStart): SessionToStart => ({
  project: line(project),
  ...(cli ? { cli } : {}),
  ...(model ? { model } : {}),
  ...(effort ? { effort } : {}),
  prompt: visible(prompt),
});

/** The project a session was asked for in, by its id, and where it would run and with what; it ends the call for one that cannot start. */
export type ResolveSession = (asked: SessionToStart) => Pick<PlannedSession, 'project' | 'details' | 'seal'>;

/** Its arguments are what readArguments checked against the schema above. */
const contentOf: { call(values: object, resolve: ResolveSession): PlanContent }['call'] = (values: PlanArguments, resolve) =>
  frozen({
    goal: line(values.goal),
    steps: values.steps.map((step, index) => ({
      id: `step-${index + 1}`,
      text: line(step.text),
      apps: [...new Set(lines(step.apps ?? []))],
      sessions: (step.sessions ?? []).map(session).map((asked) => ({ ...asked, ...resolve(asked) })),
      marks: risksOf(step.does ?? [], [step.text, ...(step.sessions ?? []).map(({ prompt }) => prompt)]),
    })),
    risks: lines(values.risks),
    touches: lines(values.touches),
    alternatives: lines(values.alternatives),
    questions: lines(values.questions),
  });

const STEPS_ARE = `"steps" must be a list of 1 to 12 steps, each an object with "text" (one sentence, up to 400 characters), "does" (any of ${KINDS.join(', ')}), "apps" (up to 5 names) and "sessions" (up to 3, each an object with "project" and "prompt" and, only when chosen, "cli" (claude, codex or opencode), "model" and "effort").`;

/** A model's arguments as a plan, or the call ends with a sentence that says what is wrong. */
export function planContent(args: unknown, resolve: ResolveSession): PlanContent {
  const read = readArguments(PLAN_TOOL, args);
  if (!('error' in read)) return contentOf(read.values, resolve);
  return refuse(read.error.startsWith('"steps"') ? STEPS_ARE : read.error.replace('session ids', 'sentences, each up to 400 characters'));
}

export const withoutStep = (content: PlanContent, id: string): PlanContent => frozen({ ...content, steps: content.steps.filter((step) => step.id !== id) });

/** Every app the plan uses. */
export const appsOf = ({ steps }: PlanContent): string[] => [...new Set(steps.flatMap(({ apps }) => apps))];

/** What tells one text of a plan from any other. */
export const hashOf = (id: string, revision: number, content: PlanContent): string =>
  createHash('sha256')
    .update(JSON.stringify([id, revision, content]))
    .digest('hex');
