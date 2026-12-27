// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs the tools of the voice, whose model has no others. A tool does
// nothing by itself: it says which action of the table it is (levels.ts), and
// how to do it. What needs no yes is done here at once; for the rest the user is
// asked, the call ends there, and it is done on their yes even when nobody waits
// (manage/open-requests.ts). The model hears neither the level nor how to raise
// or lower it.

import { OpenRequests, type KnownRequest, type OpenRequestsDeps } from '../manage/open-requests';
import { planContent, type PlanContent } from '../manage/plan-content';
import type { PlanProposals, PlanView } from '../manage/plan-proposals';
import { runTool } from '../manage/run-tool';
import type { CallOutcome } from '../session-control';
import { Refusal, refuse } from '../session-control-messages';
import { readArguments } from '../session-control-tools';
import type { Tool } from '../tool-schema';
import type { AtOnce } from './at-once';
import { VoiceConversation } from './conversation';
import type { Permissions } from './permissions';
import { Several, type Look, type OnStep, type Prepared, type VoiceTool } from './tools/kit';
import { VOICE_ID, VOICE_NAME } from './voice-id';
import type { VoiceSessions } from './voice-sessions';

/** How long a question of the voice waits: the user is there. */
const ANSWER_MS = 60_000;
/** Whose requests there are none of. */
const NOBODY = '';
const STOPPED = 'The user stopped it: nothing was done.';

/** The wait ends when it is stopped, whatever is still looked at. */
const lookOf =
  (onStep: OnStep): Look =>
  async (at, look) => {
    const stop = new AbortController();
    onStep({ is: 'looks', at, stop });
    const stopped = new Promise<never>((_, reject) => {
      stop.signal.addEventListener(
        'abort',
        () => {
          reject(new Refusal('Stopped: nothing was done.'));
        },
        { once: true },
      );
    });
    try {
      await Promise.race([look(), stopped]);
    } finally {
      onStep({ is: 'looked' });
    }
  };

export interface VoiceControlDeps {
  confirmations: OpenRequestsDeps['confirmations'];
  /** What is open now takes a click only. */
  clickOnly: () => void;
  /** What the model may call (tools/all.ts). */
  tools: readonly VoiceTool[];
  sessions: Pick<VoiceSessions, 'resolve'>;
  plans: Pick<PlanProposals, 'propose' | 'revise'>;
  /** What needs no question, by how it was heard. */
  atOnce: Pick<AtOnce, 'may'>;
  /** What the user lets it do with no question. */
  permissions: Pick<Permissions, 'may'>;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
}

export class VoiceControl {
  readonly #deps: VoiceControlDeps;
  readonly #requests: OpenRequests;

  constructor(deps: VoiceControlDeps) {
    this.#deps = deps;
    this.#requests = new OpenRequests(
      { confirmations: deps.confirmations, log: deps.log },
      {
        who: 'voice',
        goOn: 'Tell them that it is on the screen, and wait for what they say.',
        timeoutMs: ANSWER_MS,
      },
    );
  }

  readonly tools = (): Tool[] => this.#deps.tools.map(({ tool }) => tool);

  startConversation(): VoiceConversation {
    return new VoiceConversation(this.#deps.clickOnly);
  }

  /** One call of the model's. Never throws. `onStep` is told how it goes, for the user. */
  async call(name: string, args: unknown, conversation: VoiceConversation, onStep: OnStep = () => {}): Promise<CallOutcome> {
    const { log, tools } = this.#deps;
    const found = tools.find(({ tool }) => tool.name === name);
    if (!found) return { ok: false, error: `Unknown tool: ${name}.` };
    if (found.whenWrong && 'error' in readArguments(found.tool, args)) return { ok: false, error: found.whenWrong };
    const run = async (checked: object): Promise<unknown> => {
      try {
        return await this.#do(await found.prepare(checked, conversation), conversation, onStep);
      } catch (err) {
        if (err instanceof Several && !conversation.isStopped()) onStep({ is: 'several', candidates: err.candidates, withChosen: err.withChosen });
        throw err;
      }
    };
    const outcome = await runTool({ tool: found.tool, args, run }, (err) => {
      log.error('[voice] call failed:', name, err);
    });
    // Never what was asked, or answered.
    log.info(`[voice] ${name}: ${outcome.ok ? 'done' : 'refused'}`);
    return outcome;
  }

  /** What became of what the user was asked in this conversation, after a wait for it. A "waiting" call says its requestId; that of another conversation is as one that never was. */
  stateOf(requestId: string, conversation: VoiceConversation, wait: { seconds: number; signal?: AbortSignal }): Promise<KnownRequest> {
    return this.#requests.stateOf(conversation.hasAsked(requestId) ? VOICE_ID : NOBODY, requestId, { seconds: wait.seconds, signal: wait.signal });
  }

  /** A model's plan, put in front of the user; the call ends with a sentence for the model when it cannot be one. */
  propose(args: unknown, conversation: VoiceConversation): PlanView {
    return this.#deps.plans.propose(this.#contentOf(args, conversation), conversation.answersFor('approve_plan'));
  }

  /** Another text for the plan there is: the user has to approve it again. */
  revise(args: unknown, conversation: VoiceConversation): PlanView {
    return this.#deps.plans.revise(this.#contentOf(args, conversation), conversation.answersFor('approve_plan'));
  }

  #contentOf(args: unknown, conversation: VoiceConversation): PlanContent {
    return planContent(args, (asked) => this.#deps.sessions.resolve({ ...asked, project: conversation.projectNamed(asked.project) }));
  }

  /** Whether what may need a yes is done without: the user allowed it once and for all, or asked for it themselves just now. */
  #isFree(prepared: Extract<Prepared, { asking: unknown }>, conversation: VoiceConversation): boolean {
    const { atOnce, permissions } = this.#deps;
    return permissions.may(prepared.action, conversation.heard) || ('isAskedFor' in prepared && prepared.isAskedFor && atOnce.may(prepared.action, conversation.by));
  }

  async #do(prepared: Prepared, conversation: VoiceConversation, onStep: OnStep): Promise<unknown> {
    // What was got ready took a moment, in which they may have said stop.
    if (conversation.isStopped()) refuse(STOPPED);
    const { action, shown, act } = prepared;
    onStep({ is: 'begun', action, shown });
    const done = async (): Promise<unknown> => {
      const acted = await act(lookOf(onStep));
      const heard = conversation.tell(acted.answer);
      onStep({ is: 'done', acted });
      return heard;
    };
    if (!('asking' in prepared) || this.#isFree(prepared, conversation)) return done();
    const answers = conversation.answersFor(prepared.action);
    const id = this.#requests.ask({ sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME }, { tool: prepared.action, ...prepared.asking, answers }, done);
    conversation.asked(id);
    onStep({ is: 'asked', requestId: id });
    return this.stateOf(id, conversation, { seconds: 0 });
  }
}
