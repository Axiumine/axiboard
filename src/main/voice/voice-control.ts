// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs the tools of the voice, whose model has no others. A tool does
// nothing by itself: it says which action of the table it is (levels.ts), and
// how to do it. What needs no yes is done here at once; for the rest the user is
// asked, the call ends there, and it is done on their yes even when nobody waits
// (manage/open-requests.ts). The model hears neither the level nor how to raise
// or lower it.

import { OpenRequests, type KnownRequest, type OpenRequestsDeps } from '../manage/open-requests';
import { planContent } from '../manage/plan-content';
import type { PlanProposals, PlanView } from '../manage/plan-proposals';
import { runTool, type RunTool } from '../manage/run-tool';
import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { CallOutcome } from '../session-control';
import { choice, MAKES_OTHERS_ACT, schema, text, type Tool } from '../tool-schema';
import { OwnWords, UserText, type VoiceAnswer } from './answers';
import { VoiceConversation } from './conversation';
import type { AskedAction, FreeAction } from './levels';
import { VOICE_ID, VOICE_NAME } from './voice-id';
import type { Started, VoiceSessions } from './voice-sessions';

/** How long a question of the voice waits: the user is there. */
const ANSWER_MS = 60_000;

/** An action, ready to be done: one that needs a yes always comes with the question. */
type Prepared =
  | { action: FreeAction; act: () => Promise<VoiceAnswer> }
  | { action: AskedAction; asking: { title: string; details: ConfirmationDetail[]; projectId?: string }; act: () => Promise<VoiceAnswer> };
type Prepare<Args> = (args: Args, conversation: VoiceConversation) => Prepared;

const WHERE = {
  project: text('The project it works in, by its name.', { minLength: 1, maxLength: 200 }),
  cli: choice('Which CLI runs it, only when the user named one.', ['claude', 'codex', 'opencode']),
  model: text('The model, as its CLI names it, only when the user named one.', { minLength: 1, maxLength: 200 }),
  effort: text('How hard the model thinks, only when the user said so.', { minLength: 1, maxLength: 64 }),
};
const START_SESSION: Tool = {
  name: 'start_session',
  description: 'Open a session of a coding agent in a project and give it a task. The user reads all of it and says yes first: the answer is "waiting" until then.',
  inputSchema: schema({
    ...WHERE,
    prompt: text('What the session must do, in full: it hears nothing of this conversation.', { minLength: 1, maxLength: 20000 }),
  }, ['project', 'prompt']),
  annotations: MAKES_OTHERS_ACT,
};
const START_EMPTY_SESSION: Tool = {
  name: 'start_empty_session',
  description: 'Open a session of a coding agent in a project, with no task: the user writes to it.',
  inputSchema: schema(WHERE, ['project']),
  annotations: MAKES_OTHERS_ACT,
};

type StartArgs = Parameters<VoiceSessions['withTask']>[0];

export interface VoiceControlDeps {
  confirmations: OpenRequestsDeps['confirmations'];
  /** What is open now takes a click only. */
  clickOnly: () => void;
  sessions: Pick<VoiceSessions, 'withTask' | 'empty' | 'resolve'>;
  plans: Pick<PlanProposals, 'propose' | 'revise'>;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

export class VoiceControl {
  readonly #deps: VoiceControlDeps;
  readonly #requests: OpenRequests;

  constructor(deps: VoiceControlDeps) {
    this.#deps = deps;
    this.#requests = new OpenRequests({ confirmations: deps.confirmations, log: deps.log }, {
      who: 'voice', goOn: 'Tell them that it is on the screen, and wait for what they say.', timeoutMs: ANSWER_MS,
    });
  }

  readonly tools = (): Tool[] => [START_SESSION, START_EMPTY_SESSION];

  startConversation(): VoiceConversation {
    return new VoiceConversation(this.#deps.clickOnly);
  }

  /** One call of the model's. Never throws. */
  async call(name: string, args: unknown, conversation: VoiceConversation): Promise<CallOutcome> {
    const { log } = this.#deps;
    const tool = this.tools().find(candidate => candidate.name === name);
    const run = this.#runs(conversation).get(name);
    if (!tool || !run) return { ok: false, error: `Unknown tool: ${name}.` };
    const outcome = await runTool({ tool, args, run }, (err) => { log.error('[voice] call failed:', name, err); });
    // Never what was asked, or answered.
    log.info(`[voice] ${name}: ${outcome.ok ? 'done' : 'refused'}`);
    return outcome;
  }

  /** What became of what the user was asked, after a wait for it. A "waiting" call says its requestId. */
  stateOf(requestId: string, wait: { seconds: number; signal?: AbortSignal }): Promise<KnownRequest> {
    return this.#requests.stateOf(VOICE_ID, requestId, { seconds: wait.seconds, signal: wait.signal });
  }

  /** A model's plan, put in front of the user; the call ends with a sentence for the model when it cannot be one. */
  propose(args: unknown, conversation: VoiceConversation): PlanView {
    const { plans, sessions } = this.#deps;
    return plans.propose(planContent(args, sessions.resolve), conversation.answersFor('approve_plan'));
  }

  /** Another text for the plan there is: the user has to approve it again. */
  revise(args: unknown, conversation: VoiceConversation): PlanView {
    const { plans, sessions } = this.#deps;
    return plans.revise(planContent(args, sessions.resolve), conversation.answersFor('approve_plan'));
  }

  #runs(conversation: VoiceConversation): Map<string, RunTool> {
    const run = <Args extends object>(prepare: Prepare<Args>) => (args: Args) => this.#do(prepare(args, conversation), conversation);
    const runs: Record<string, RunTool> = {
      start_session: run(this.#startSession),
      start_empty_session: run(this.#startEmptySession),
    };
    return new Map(Object.entries(runs));
  }

  async #do(prepared: Prepared, conversation: VoiceConversation): Promise<unknown> {
    const done = async (): Promise<unknown> => conversation.tell(await prepared.act());
    if (!('asking' in prepared)) return done();
    const { action, asking } = prepared;
    const id = this.#requests.ask({ sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME }, { tool: action, ...asking, answers: conversation.answersFor(action) }, done);
    return this.stateOf(id, { seconds: 0 });
  }

  readonly #startSession: Prepare<StartArgs> = (args, conversation) => {
    const { title, projectId, details, start } = this.#deps.sessions.withTask(args);
    return { action: 'start_session', asking: { title, projectId, details }, act: async () => startedIn(conversation, await start()) };
  };

  readonly #startEmptySession: Prepare<Omit<StartArgs, 'prompt'>> = (args, conversation) => {
    const { title, projectId, details, makesWorktree, start } = this.#deps.sessions.empty(args);
    const act = async () => startedIn(conversation, await start());
    return makesWorktree ? { action: 'start_empty_session_in_worktree', asking: { title, projectId, details }, act } : { action: 'start_empty_session', act };
  };
}

const startedIn = (conversation: VoiceConversation, { sessionId, project }: Started): OwnWords =>
  OwnWords.of({ session: conversation.refOf({ kind: 'session', id: sessionId }), project: new UserText(project) });
