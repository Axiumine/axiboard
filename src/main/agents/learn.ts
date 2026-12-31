// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions that write a proposal for an agent, only when the user asks. A question is prepared first: the window
// shows the CLI, the account and the whole text, and nothing goes until the user sends it. It is one closed question
// (reasoning/cli-question.ts): no tool and no file, and its answer changes nothing by itself.

import type { AgentLearnChoice, AgentLearnPreview, AgentLearnResult } from '../../common/ipc/agents-learn-api';
import { fieldsOf, isList } from '../../common/unknown-values';
import { AGENT_CLIS, type AgentCli } from '../../../shared/src/agent-profile';
import { ReasoningProblem } from '../reasoning/problem';
import { Refusal } from '../session-control-messages';
import { providerOf } from './ask-prompt';
import { planFromSession, planLessons, planSkill } from './learn-from-session';
import { planDraft, planProject, planQuestions } from './learn-new-agent';
import { planTidy } from './learn-tidy';
import type { LearnDeps, LearnOutcome, LearnPlan } from './learn-types';

/** How long an answer is waited for. */
const WITHIN_MS = 240_000;
/** The questions that are kept at once, prepared or answered: the oldest goes first. */
const KEPT = 8;
const MAX_ID = 200;

interface Job {
  plan: LearnPlan;
  controller: AbortController;
  /** Whether it was sent: a question goes once. */
  isSent: boolean;
  apply?: LearnOutcome['apply'];
}

function idOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > MAX_ID) throw new Refusal('This is not an id.');
  return value;
}

function cliOf(deps: LearnDeps, value: unknown): AgentCli | undefined {
  if (value === undefined) return undefined;
  const cli = AGENT_CLIS.find((one) => one === value);
  if (!cli || !deps.isCliEnabled(cli)) throw new Refusal('This CLI is not on. See Settings › CLIs & sessions.');
  return cli;
}

async function planOf(deps: LearnDeps, request: unknown): Promise<LearnPlan> {
  const fields = fieldsOf(request);
  const { kind, description, answers } = fields;
  const cli = cliOf(deps, fields.cli);
  const session = () => ({ sessionId: idOf(fields.sessionId), profileId: idOf(fields.profileId), cli });
  if (kind === 'session') return planFromSession(deps, session());
  if (kind === 'skill') return planSkill(deps, session());
  if (kind === 'questions') return planQuestions(deps, { description, cli });
  if (kind === 'draft') return planDraft(deps, { description, answers, cli });
  if (kind === 'project') return planProject(deps, { projectId: idOf(fields.projectId), cli });
  if (kind === 'tidy') return planTidy(deps, { profileId: idOf(fields.profileId), cli });
  if (kind === 'lessons') return planLessons(deps, { projectId: idOf(fields.projectId), phaseId: idOf(fields.phaseId), profileId: idOf(fields.profileId), cli });
  throw new Refusal('This is not a question Axiboard asks.');
}

function choiceOf(value: unknown): AgentLearnChoice {
  const { kind, name, role, commands, memories, index } = fieldsOf(value);
  const places = (list: unknown): number[] => (isList(list) ? list.filter((one): one is number => Number.isSafeInteger(one)) : []);
  if (kind === 'change' && typeof index === 'number' && Number.isSafeInteger(index)) return { kind, index };
  if (kind === 'create' && typeof name === 'string' && typeof role === 'string') return { kind, name, role, commands: places(commands), memories: places(memories) };
  throw new Refusal('This is not a choice.');
}

export class AgentLearning {
  readonly #deps: LearnDeps;
  readonly #jobs = new Map<string, Job>();

  constructor(deps: LearnDeps) {
    this.#deps = deps;
  }

  async prepare(request: unknown): Promise<AgentLearnPreview> {
    const deps = this.#deps;
    const plan = await planOf(deps, request);
    if (!deps.isCliEnabled(plan.cli)) throw new Refusal('The CLI of this agent is turned off. Choose another one, or turn it on in Settings › CLIs & sessions.');
    const jobId = deps.randomId();
    this.#keep(jobId, { plan, controller: new AbortController(), isSent: false });
    const text = `${plan.system}\n\n${plan.user}`;
    return {
      jobId,
      cli: plan.cli,
      clis: AGENT_CLIS.filter((cli) => deps.isCliEnabled(cli)),
      account: deps.account(plan.cli, plan.askedFor, plan.projectId),
      provider: providerOf(plan.cli, plan.model),
      text,
      characters: text.length,
      tokens: Math.ceil(text.length / 4),
      masked: plan.masked,
    };
  }

  async send(jobId: unknown): Promise<AgentLearnResult> {
    const job = this.#job(jobId);
    if (job.isSent) throw new Refusal('This question was sent already.');
    job.isSent = true;
    const { plan, controller } = job;
    const { cli, model, effort, system, user, schema, askedFor } = plan;
    const late = AbortSignal.timeout(WITHIN_MS);
    const answer = await this.#answer({ cli, model, effort, system, user, schema, systemInFile: true, ...(askedFor !== undefined && { askedFor }) }, AbortSignal.any([controller.signal, late]), late);
    // Cancelled while it came: nothing of it is kept.
    if (controller.signal.aborted) throw new Refusal('Cancelled.');
    const outcome = plan.finish(answer);
    job.apply = outcome.apply;
    return outcome.result;
  }

  cancel(jobId: unknown): void {
    const id = idOf(jobId);
    this.#jobs.get(id)?.controller.abort();
    this.#jobs.delete(id);
  }

  apply(jobId: unknown, choice: unknown): { profileId: string } {
    const job = this.#job(jobId);
    if (!job.apply) throw new Refusal('There is nothing to apply.');
    const done = job.apply(choiceOf(choice));
    // An agent is created once.
    if (fieldsOf(choice).kind === 'create') this.#jobs.delete(idOf(jobId));
    return done;
  }

  async #answer(question: Parameters<LearnDeps['ask']>[0], signal: AbortSignal, late: AbortSignal): Promise<string> {
    try {
      return await this.#deps.ask(question, signal);
    } catch (err) {
      if (late.aborted) throw new Refusal('The answer took too long, and the question was stopped.');
      if (err instanceof ReasoningProblem) throw new Refusal(err.message);
      throw err;
    }
  }

  #job(jobId: unknown): Job {
    const job = this.#jobs.get(idOf(jobId));
    if (!job) throw new Refusal('This question is gone. Ask again.');
    return job;
  }

  #keep(id: string, job: Job): void {
    this.#jobs.set(id, job);
    for (const [old, { controller }] of this.#jobs) {
      if (this.#jobs.size <= KEPT) return;
      controller.abort();
      this.#jobs.delete(old);
    }
  }
}
