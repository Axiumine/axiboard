// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON Schemas of what each stage of the software factory answers
// (claude -p --json-schema). They mirror src/common/factory/outputs.d.ts: every
// field is required, enums fix the verdicts, and nothing else is allowed.

import type { ApproveOutput, BuildOutput, IntakeOutput, OpinionOutput, ReviewOutput, SpecOutput } from '../../common/factory/outputs';
import type { AnswerSchema } from './stage-validate';

type Schema = Record<string, unknown>;

const text = (description: string): Schema => ({ type: 'string', description });
const flag = (description: string): Schema => ({ type: 'boolean', description });
const list = (items: Schema, description: string): Schema => ({ type: 'array', items, description });
const words = (description: string): Schema => list({ type: 'string' }, description);
const choice = (values: string[], description: string): Schema => ({ type: 'string', enum: values, description });

/** An object whose every property is required and that allows nothing else. */
function object(properties: Record<string, Schema>): Schema {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

const summary = words('3 to 5 short bullets a person can skim: what happened in this step and why.');

const INTAKE_SCHEMA: AnswerSchema<IntakeOutput> = object({
  decision: choice(['ACCEPT', 'NEEDS-INFO', 'REJECT'], 'Whether the work is built, needs an answer first, or is turned down.'),
  risk: choice(['low', 'medium', 'high'], 'How risky the change is. Rate it on every decision, with your best guess when not accepting.'),
  surfaces: list(
    { type: 'string', enum: ['ui', 'security'] },
    'ui: a person sees the change on a screen. security: it touches auth, permissions, untrusted input, secrets or payments. Empty when neither.',
  ),
  rescoped: flag('True when the scope differs from what the item asked for.'),
  summary,
  scope: text('ACCEPT: what will be built and what is left out, specific about behaviour. Empty otherwise.'),
  why: text('Two or three sentences on the decision, citing the code you looked at.'),
  questions: words('NEEDS-INFO: the fewest questions that unblock the work, each answerable in a line. Empty otherwise.'),
  assumed: list(
    object({
      answer: text('The answer you would give, as a decision a builder can follow.'),
      reversible: flag('True only when a later change can undo it at a small cost: no data, money, access, public name, message to people or format others rely on.'),
    }),
    'NEEDS-INFO: one entry per question, in the same order: what the factory would go on with if nobody answered. Empty otherwise.',
  ),
  rest: words('ACCEPT with a smaller scope: the parts of the item you left out that should still be built, each as one task that stands on its own and fits one pull request, in the order to build them, at most 5. Empty otherwise.'),
  dependsOn: words('Keys from the list of open work items that must be built before this one. Empty when none.'),
});

const SPEC_SCHEMA: AnswerSchema<SpecOutput> = object({
  title: text('A short title for the work.'),
  summary,
  context: text('Where the work lives today: files, components and data, with real paths, and how they work now.'),
  requirements: words('What must be true when the work is done, one requirement per entry.'),
  acceptance: list(
    object({
      criterion: text('One observable behaviour.'),
      verify: text('How someone with only the repository checks it: a command, a page, a file.'),
    }),
    'The acceptance criteria. The builder tests against them and the approver checks them.',
  ),
  outOfScope: words('What a reasonable builder might be tempted to do but must not, including everything intake left out.'),
  assumptions: words('Calls made where the item was ambiguous, each with its reason.'),
  touches: words('Repository paths the builder is expected to change.'),
});

const BUILD_SCHEMA: AnswerSchema<BuildOutput> = object({
  status: choice(['READY', 'BLOCKED'], 'READY when the spec is met and the checks pass; BLOCKED when it cannot be met.'),
  summary,
  changes: words('The files changed, each with what the change does.'),
  acceptance: list(
    object({
      criterion: text('The acceptance criterion, as the spec words it.'),
      met: flag('Whether it is met.'),
      evidence: text('The command you ran and its result, or what you saw.'),
    }),
    'One entry per acceptance criterion of the spec.',
  ),
  validation: words('The commands run and whether each passed.'),
  log: text('What this round did and, from round 2, what it did about each gate failure, review finding or piece of feedback.'),
  blocked: text('BLOCKED: exactly what blocks the work. Empty otherwise.'),
});

const REVIEW_SCHEMA: AnswerSchema<ReviewOutput> = object({
  verdict: choice(['PASS', 'CHANGES'], 'CHANGES only for real problems in the scope of the spec; PASS otherwise.'),
  summary,
  findings: list(
    object({
      where: text('path:line, the line as the file in the worktree has it and never as diff.patch has it, or the page.'),
      problem: text('What is wrong and why it matters.'),
      fix: text('The change you want.'),
    }),
    'Blocking problems. Empty on PASS.',
  ),
  notes: words('Non-blocking observations.'),
});

const APPROVE_SCHEMA: AnswerSchema<ApproveOutput> = object({
  decision: choice(['APPROVE', 'ESCALATE'], 'APPROVE to go on; ESCALATE when the change must not go on as it is, as the prompt says.'),
  summary,
  why: text('Two or three sentences on the decision.'),
  acceptance: list(
    object({
      criterion: text('The acceptance criterion of the spec.'),
      met: flag('Whether it is met.'),
      how: text('How you know.'),
    }),
    'One entry per acceptance criterion of the spec.',
  ),
  forHuman: text('ESCALATE: the one decision or check the person must give and the files to look at or, where the prompt says that nobody is asked, what the builder must put right. Empty otherwise.'),
  kind: choice(
    ['product', 'rule', 'quality', 'none'],
    'ESCALATE: a product decision, a rule of the factory, or the quality of the change. none on APPROVE.',
  ),
});

const OPINION_SCHEMA: AnswerSchema<OpinionOutput> = object({
  move: choice(['retry', 'round', 'respec', 'person'], 'One of the moves the prompt lists.'),
  why: text('The cause of the stop, in one or two sentences.'),
  guidance: text('round and respec: what to do differently and where. Empty otherwise.'),
});

export { APPROVE_SCHEMA, BUILD_SCHEMA, INTAKE_SCHEMA, OPINION_SCHEMA, REVIEW_SCHEMA, SPEC_SCHEMA };
