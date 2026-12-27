// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task thought through once, by the local model or by a CLI of the user, into
// a plan of the app's own type. An answer that is not one, or that is in another
// language than the task, is asked for again once, with what was wrong; then
// the user is told.

import { isWorkCli, providerLabel, type WorkChoice } from '../../../shared/src/settings-work';
import type { LocalModel } from '../local-model/service';
import { ModelProblem } from '../local-model/problem';
import { planContent, type PlanContent, type ResolveSession, type SessionToStart } from '../manage/plan-content';
import { Refusal } from '../session-control-messages';
import type { CliQuestions } from './cli-question';
import { jsonIn } from './json-answer';
import { languageOf, NAMES, type Language } from './language';
import { againMessage, planMessage, planSchema, planSystem, type PlanAsked } from './plan-request';
import { ReasoningProblem, stopHere } from './problem';

export interface ThinkerDeps {
  local: Pick<LocalModel, 'answer'>;
  cli: Pick<CliQuestions, 'ask'>;
  resolve: ResolveSession;
}

/** One question to whoever thinks. `sent`: hears of each text before it goes, to show it to the user. */
export interface Asking {
  who: WorkChoice;
  signal: AbortSignal;
  sent: (message: string) => void;
}

/** `images`: PNG or JPEG, in memory alone. */
export interface OneQuestion {
  system: string;
  user: string;
  schema: object | null;
  images?: readonly Buffer[];
  maxTokens?: number;
}

export interface Thought {
  content: PlanContent;
  /** It came in another language, twice. */
  isInOtherLanguage: boolean;
}

const MAX_TOKENS = 3000;

const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** Without what the schema makes a model say even when it chose nothing. */
const withoutBlanks = (value: unknown): unknown => {
  if (isList(value)) return value.filter((each) => each !== '').map(withoutBlanks);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, each]) => each !== '' && each !== null)
      .map(([key, each]) => [key, withoutBlanks(each)]),
  );
};

const wordsOf = ({ goal, steps, risks, questions }: PlanContent): string => [goal, ...steps.map(({ text }) => text), ...risks, ...questions].join('\n');

export class Thinker {
  readonly #deps: ThinkerDeps;

  constructor(deps: ThinkerDeps) {
    this.#deps = deps;
  }

  /** Throws a ReasoningProblem, with a sentence for the user. */
  async plan(asked: Omit<PlanAsked, 'language'>, asking: Asking): Promise<Thought> {
    const language = languageOf(asked.change?.wanted ? `${asked.task}\n${asked.change.wanted}` : asked.task);
    const message = planMessage({ ...asked, language });
    const idOf = new Map(asked.projects.map(({ ref, id }) => [ref, id]));
    const schema = planSchema([...idOf.keys()]);
    const question = { language, schema, resolve: (session: SessionToStart) => this.#deps.resolve({ ...session, project: idOf.get(session.project) ?? session.project }) };
    const first = await this.#try(message, question, asking);
    if (first.content && !first.problem) return { content: first.content, isInOtherLanguage: false };
    const second = await this.#try(againMessage(message, first.answer, first.problem), question, asking);
    const content = second.content ?? first.content;
    if (!content) return stopHere(`${providerLabel(asking.who.provider)} gave back no plan that can be used, twice. ${second.problem}`);
    return { content, isInOtherLanguage: !second.content || second.problem !== '' };
  }

  async #try(message: string, { language, schema, resolve }: { language: Language | null; schema: object; resolve: ResolveSession }, asking: Asking): Promise<{ answer: string; content: PlanContent | null; problem: string }> {
    const answer = await this.ask({ system: planSystem(schema), user: message, schema }, asking);
    try {
      const content = planContent(withoutBlanks(jsonIn(answer)), resolve);
      const written = languageOf(wordsOf(content));
      const isOther = language !== null && written !== null && written !== language;
      return { answer, content, problem: isOther ? `It has to be written in ${NAMES[language]}, all of it.` : '' };
    } catch (err) {
      if (!(err instanceof Refusal)) throw err;
      return { answer, content: null, problem: err.message };
    }
  }

  /** One question with one answer, and nothing else. */
  async ask({ system, user, schema, images = [], maxTokens = MAX_TOKENS }: OneQuestion, { who: { provider, model, effort }, signal, sent }: Asking): Promise<string> {
    sent(user);
    if (isWorkCli(provider)) return this.#deps.cli.ask({ cli: provider, model, effort, system, user, schema, images }, signal);
    try {
      const seen = images.map((image) => image.toString('base64'));
      return await this.#deps.local.answer({ system, user, maxTokens, ...(seen.length && { images: seen }), ...(schema && { format: schema }) }, signal);
    } catch (err) {
      if (err instanceof ModelProblem) throw new ReasoningProblem(err.forUser, err);
      throw err;
    }
  }
}
