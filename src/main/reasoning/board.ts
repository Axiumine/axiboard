// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board: a task the user wants thought through before anything is done, who
// thinks, what left the computer for it, and the plan that comes of it, which
// they change, have explained and approve. It holds what was said, so it is in
// memory alone and goes with the app.
//
// What it does with the plan goes through PlanProposals, which says what counts
// as a yes; thinking changes nothing but the text of a plan nobody approved.

import type { Answers } from '../../common/ipc/confirmations-api';
import type { VoiceBoard, VoiceThinker } from '../../common/ipc/voice-plan-api';
import { isWorkCli, providerLabel, type WorkChoice, type WorkCli } from '../../../shared/src/settings-work';
import type { PlanContent } from '../manage/plan-content';
import type { PlanProposals, PlanView } from '../manage/plan-proposals';
import { Refusal } from '../session-control-messages';
import type { SaidBy } from '../voice/levels';
import type { Heard } from '../voice/permissions';
import { boardPlan, type StepsNow } from './board-view';
import { explainMessage, explainSystem, explanationIn } from './explain';
import { languageOf } from './language';
import type { NamedProject } from './plan-request';
import { ReasoningProblem } from './problem';
import type { Asking, Thinker } from './thinker';

export interface BoardDeps {
  thinker: Pick<Thinker, 'plan' | 'ask'>;
  plans: PlanProposals;
  steps: StepsNow;
  /** Who thinks, as the user chose it in Settings. */
  chosen: () => WorkChoice;
  /** The model of this computer, by its name. */
  localModel: () => string;
  isCliEnabled: (cli: WorkCli) => boolean;
  /** How the conversation there is now lets a plan be approved: a text others wrote raises it (voice/levels.ts). */
  answers: () => Answers;
  /** How the microphone was opened for what was said last. */
  heardBy: () => SaidBy;
  /** Whether the user lets a plan begin with no question (voice/permissions.ts). */
  mayCarryOut: (content: PlanContent, heard: Heard) => boolean;
  /** Asks the user before anything of theirs goes to this one the first time. False: not sent. */
  mayGoOut: (by: VoiceThinker, signal: AbortSignal) => Promise<boolean>;
  /** Whether it is let already, and nothing is asked. */
  isLetOut: (by: VoiceThinker) => boolean;
  projects: () => readonly NamedProject[];
  projectInFront: () => Promise<string | null>;
  changed: (board: VoiceBoard | null) => void;
  now: () => number;
  log: { error(...args: unknown[]): void };
}

type At = NonNullable<VoiceBoard['thinking']>['at'];
/** Whether it began to think, or why it does not. */
export type Began = 'thinking' | 'no-plan' | 'at-work';

interface Notes extends Pick<VoiceBoard, 'request' | 'thinking' | 'by' | 'sent' | 'problem' | 'isInOtherLanguage' | 'explanation'> {
  /** The plan these are about. */
  planId: string | null;
}
const NOTHING: Notes = { request: '', thinking: null, by: null, sent: [], problem: null, isInOtherLanguage: false, explanation: null, planId: null };

const CLIS: readonly WorkCli[] = ['claude', 'codex', 'opencode'];
const NOT_SENT = 'Nothing was sent, so there is no answer.';
const CHANGED_MEANWHILE = 'The plan changed while this was being thought through. Ask again.';
const IS_OPEN = new Set<PlanView['state']>(['proposed', 'approved', 'paused']);

const thinkerOf = ({ provider, model, effort }: WorkChoice): VoiceThinker => ({ provider, label: providerLabel(provider), model, effort });

export class Board {
  readonly #deps: BoardDeps;
  #notes: Notes = NOTHING;
  /** The text of the plan before the one there is. */
  #before: { id: string; revision: number; content: PlanContent } | null = null;
  #last: { id: string; revision: number; content: PlanContent } | null = null;
  /** A plan that was over when the window was closed. */
  #over: string | null = null;
  #asked: () => Began = () => 'no-plan';
  #ending = new AbortController();
  /** How the plan of this task may be approved. It only goes up, until another task. */
  #level: Answers = 'voice-or-click';
  /** How the task was asked for. */
  #by: SaidBy = 'hand';

  constructor(deps: BoardDeps) {
    this.#deps = deps;
  }

  /** Null while there is nothing to show. */
  view(): VoiceBoard | null {
    const { planId, ...notes } = this.#notes;
    const plan = this.#shown();
    if (!plan && !notes.thinking && !notes.problem) return null;
    const before = this.#before && this.#before.id === planId ? this.#before.content : null;
    return { ...notes, others: this.#others(), plan: plan && boardPlan(plan, before, this.#deps.steps) };
  }

  /** The plan has another text, or another state. */
  planChanged({ id, revision, content }: PlanView): void {
    if (this.#last?.id !== id || this.#last.revision !== revision) {
      this.#before = this.#last?.id === id ? this.#last : null;
      this.#last = { id, revision, content };
      // One made while talking has none of the notes of another, and an explanation was of the text before.
      const isAnother = id !== this.#notes.planId && !this.#notes.thinking;
      this.#notes = { ...(isAnother ? NOTHING : this.#notes), planId: id, explanation: null };
    }
    this.tell();
  }

  /** The window was closed: what is over is not shown again. */
  windowClosed(): void {
    const plan = this.#deps.plans.current();
    if (this.#notes.thinking || (plan && IS_OPEN.has(plan.state))) return;
    this.#over = plan?.id ?? null;
    this.#notes = NOTHING;
  }

  tell(): void {
    this.#deps.changed(this.view());
  }

  /** What is asked next comes from a paired device: a plan that comes of it begins by itself as one of a device may (voice/permissions.ts). */
  askedFromDevice(): void {
    this.#by = 'device';
  }

  // --- Thinking ---

  /** A task, thought through by whom the user chose. It goes on by itself: the board tells. */
  think(request: string): Began {
    if (this.#isAtWork()) return 'at-work';
    // The one that waits is for something else: a yes must not be for it while this one is thought of.
    this.#deps.plans.stop();
    this.#notes = { ...NOTHING, request };
    this.#level = this.#deps.answers();
    this.#by = this.#deps.heardBy();
    return this.#plan(this.#deps.chosen());
  }

  /** The same task, by another one. The plan there is stays until the other comes. */
  thinkWith(provider: string): Began {
    const who = this.#named(provider);
    return this.#notes.request && who ? this.#plan(who) : 'no-plan';
  }

  /** What was asked last and did not come, asked again. */
  again(): Began {
    return this.#notes.problem ? this.#asked() : 'no-plan';
  }

  /** Whether another text is being written: a yes to the one there is would be for what goes away. */
  isRewriting(): boolean {
    const at = this.#notes.thinking?.at;
    return at === 'plan' || at === 'change';
  }

  /** What the user wants otherwise: the whole plan is written again, and approved again. */
  change(wanted: string): Began {
    const plan = this.#deps.plans.current();
    if (!plan || !IS_OPEN.has(plan.state)) return 'no-plan';
    if (plan.steps.some(({ state }) => state === 'running') && plan.state === 'approved') return 'at-work';
    const who = this.#who();
    this.#levelNow();
    this.#asked = () => this.change(wanted);
    void this.#thinking('change', who, async (asking) => {
      const { content, isInOtherLanguage } = await this.#deps.thinker.plan({ task: this.#notes.request || plan.content.goal, change: { plan: plan.content, wanted }, ...(await this.#places()) }, asking);
      return () => {
        this.#checkStill(plan);
        // One the user does by themselves stays theirs.
        const now = this.#deps.plans.current();
        if (now?.level === 'click') this.#level = 'click';
        const isPermitted = now?.mode !== 'guide' && this.#mayBegin(content);
        this.#setPlan(this.#deps.plans.revise(content, this.#levelNow(), isPermitted), who, isInOtherLanguage);
      };
    });
    return 'thinking';
  }

  /** More words, on all of it or on one step. */
  explain(step: number | null): Began {
    const plan = this.#deps.plans.current();
    // One that is over goes to nobody any more, and must not end what is being thought of now.
    if (!plan || !IS_OPEN.has(plan.state) || (step !== null && !plan.content.steps[step - 1])) return 'no-plan';
    const who = this.#who();
    this.#asked = () => this.explain(step);
    void this.#thinking('explanation', who, async (asking) => {
      const { content } = plan;
      const user = explainMessage({ content, step, language: languageOf(content.steps.map(({ text }) => text).join('\n')) });
      const answer = await this.#deps.thinker.ask({ system: explainSystem(!isWorkCli(who.provider)), user, schema: null }, asking);
      return () => {
        this.#checkStill(plan);
        this.#notes = { ...this.#notes, explanation: { step, ...explanationIn(answer) } };
      };
    });
    return 'thinking';
  }

  /** Whether something was being thought of. */
  cancel(): boolean {
    const wasThinking = this.#notes.thinking !== null;
    this.#ending.abort();
    this.#notes = { ...this.#notes, thinking: null };
    if (wasThinking) this.tell();
    return wasThinking;
  }

  // --- Inside ---

  /** As the conversation said when something was asked, or says when it comes: whichever asks more of the user. */
  #levelNow(): Answers {
    if (this.#deps.answers() === 'click') this.#level = 'click';
    return this.#level;
  }

  #mayBegin(content: PlanContent): boolean {
    return this.#deps.mayCarryOut(content, { by: this.#by, hasOthersText: this.#levelNow() === 'click' });
  }

  #plan(who: WorkChoice): Began {
    if (this.#isAtWork()) return 'at-work';
    const { request } = this.#notes;
    this.#asked = () => this.#plan(who);
    void this.#thinking('plan', who, async (asking) => {
      const { content, isInOtherLanguage } = await this.#deps.thinker.plan({ task: request, change: null, ...(await this.#places()) }, asking);
      return () => {
        this.#setPlan(this.#deps.plans.propose(content, this.#levelNow(), this.#mayBegin(content)), who, isInOtherLanguage);
      };
    });
    return 'thinking';
  }

  /** One thing is thought of at a time: another one takes its place. `think` gives what is done with the answer, unless it was cancelled meanwhile. */
  async #thinking(at: At, who: WorkChoice, think: (asking: Asking) => Promise<() => void>): Promise<void> {
    this.#ending.abort();
    const { signal } = (this.#ending = new AbortController());
    const by = thinkerOf(who);
    const goesOut = isWorkCli(who.provider);
    const begin = (asks: boolean): void => {
      this.#notes = { ...this.#notes, thinking: { by, at, since: this.#deps.now(), asks }, problem: null };
      this.tell();
    };
    const asks = goesOut && !this.#deps.isLetOut(by);
    begin(asks);
    const problem = await this.#whyNot(async () => {
      if (goesOut && !(await this.#deps.mayGoOut(by, signal))) throw new ReasoningProblem(NOT_SENT);
      signal.throwIfAborted();
      if (asks) begin(false);
      const sent = (message: string): void => {
        // Nothing goes out once it was cancelled.
        signal.throwIfAborted();
        if (goesOut) this.#notes = { ...this.#notes, sent: [...this.#notes.sent, message] };
      };
      const take = await think({ who, signal, sent });
      signal.throwIfAborted();
      take();
    }, signal);
    if (signal.aborted) return;
    this.#notes = { ...this.#notes, thinking: null, problem };
    this.tell();
  }

  async #whyNot(think: () => Promise<void>, signal: AbortSignal): Promise<string | null> {
    try {
      await think();
      return null;
    } catch (err) {
      if (err instanceof ReasoningProblem || err instanceof Refusal) return err.message;
      if (!signal.aborted) this.#deps.log.error('[voice] a task could not be thought through:', err);
      return 'Something went wrong, and there is no answer.';
    }
  }

  #setPlan({ id }: PlanView, who: WorkChoice, isInOtherLanguage: boolean): void {
    this.#notes = { ...this.#notes, planId: id, by: thinkerOf(who), isInOtherLanguage };
  }

  /** Whoever wrote the plan goes on with it. */
  #who(): WorkChoice {
    return this.#notes.by ?? this.#deps.chosen();
  }

  /** Another one, with the model it has when nobody chooses. */
  #named(provider: string): WorkChoice | null {
    const chosen = this.#deps.chosen();
    if (chosen.provider === provider) return chosen;
    if (provider === 'local') return { provider, model: this.#deps.localModel(), effort: '' };
    return isWorkCli(provider) && this.#deps.isCliEnabled(provider) ? { provider, model: '', effort: '' } : null;
  }

  /** What was thought of the text of a plan is for that text alone. */
  #checkStill({ id, revision }: PlanView): void {
    const now = this.#deps.plans.current();
    if (now?.id !== id || now.revision !== revision || !IS_OPEN.has(now.state)) throw new ReasoningProblem(CHANGED_MEANWHILE);
  }

  #isAtWork(): boolean {
    const state = this.#deps.plans.current()?.state;
    return state === 'approved' || state === 'paused';
  }

  /** The plan to show: not one that was taken away. */
  #shown(): PlanView | null {
    const plan = this.#deps.plans.current();
    return plan && plan.state !== 'withdrawn' && plan.id !== this.#over ? plan : null;
  }

  /** Who else could think, none of them on this computer. */
  #others(): VoiceBoard['others'] {
    const { by, request } = this.#notes;
    const others = CLIS.filter((cli) => cli !== by?.provider && this.#deps.isCliEnabled(cli));
    return request ? others.map((provider) => ({ provider, label: providerLabel(provider) })) : [];
  }

  async #places(): Promise<{ projects: readonly NamedProject[]; inFront: string | null }> {
    const projects = this.#deps.projects();
    const id = await this.#deps.projectInFront();
    return { projects, inFront: projects.find((project) => project.id === id)?.ref ?? null };
  }
}
