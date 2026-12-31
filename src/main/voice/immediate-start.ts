// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions a command of the grammar starts (immediate.ts): an empty one, at once or after a yes, and one with a task,
// which is what an agent is asked, after the yes that any session with a task waits for.

import type { AppCommand } from '../../common/shortcuts/app-commands';
import type { OpenedBy } from '../listening/listener';
import type { ImmediateDeps } from './immediate';
import { answersFor } from './levels';
import type { Start } from './meaning';
import type { Change } from './turns';
import { VOICE_ID, VOICE_NAME } from './voice-id';
import type { VoiceSessions } from './voice-sessions';

const ANSWER_MS = 60_000;
const NO_YES = { no: 'You said no: nothing was started.', timeout: 'There was no answer in time: nothing was started.' } as const;

/** Why a session is asked about. */
const WHY_ASKED = {
  start_empty_session_in_worktree: 'It makes a new worktree.',
  start_more_empty_sessions: 'With the name alone, one is opened every five minutes.',
  start_session: 'A session is started with your words as its task.',
} as const;
/** An empty one of an agent whose permissions are not its folder's, held for that alone: they may ask less, or more. */
const whyOfEmpty = (makesWorktree: boolean, isHeld: boolean, action: keyof typeof WHY_ASKED): string => (isHeld && !makesWorktree ? 'This agent’s permissions are not the folder’s.' : WHY_ASKED[action]);

/** The turns of what was said, as a start changes and reads them. */
export interface StartTurns {
  say(turn: number, change: Change): void;
  /** Nothing else was said after it. */
  isLatest(turn: number): boolean;
  /** A yes was given for it: it is the one the user is at. */
  claim(turn: number): void;
}

export async function openInApp(commands: ImmediateDeps['commands'], command: AppCommand): Promise<Change> {
  const answer = await commands.run(command);
  if (answer.outcome === 'done') return { state: 'done', outcome: 'Done.' };
  return { state: 'failed', outcome: answer.outcome === 'refused' ? `The voice does not do this. ${answer.why}` : 'It could not be shown now: there is nothing here to do it on, or something is open that waits for you.' };
}

type Question = Omit<ReturnType<VoiceSessions['empty']>, 'start' | 'makesWorktree' | 'widens'>;

export class ImmediateStarts {
  readonly #deps: ImmediateDeps;
  readonly #turns: StartTurns;

  constructor(deps: ImmediateDeps, turns: StartTurns) {
    this.#deps = deps;
    this.#turns = turns;
  }

  /** As many as the user asks for: only a model has a limit, and the app's name alone. One that makes a worktree is asked about, as it changes the repository. */
  async start(turn: number, asked: Start, by: OpenedBy): Promise<Change> {
    const { prompt } = asked;
    if (prompt !== undefined) return this.#withTask(turn, { ...asked, prompt }, by);
    const { start, makesWorktree, widens, ...question } = this.#deps.sessions.empty(asked);
    const { atOnce, permissions } = this.#deps;
    const action = makesWorktree ? 'start_empty_session_in_worktree' : 'start_more_empty_sessions';
    // With the app's name alone, one of an agent with permissions of its own is asked about too.
    const isHeld = makesWorktree || (widens === true && by !== 'hand');
    if (!permissions.may(action, { by, hasOthersText: false }) && (isHeld || !atOnce.may('start_empty_session', by))) {
      const refused = await this.#refusedBy(turn, question, { tool: action, why: whyOfEmpty(makesWorktree, isHeld, action) });
      if (refused) return { state: 'failed', outcome: refused };
      // The yes was for this.
      this.#turns.claim(turn);
    }
    return this.#opened(turn, (await start()).sessionId);
  }

  /** A session with a task: the yes that any of them waits for. */
  async #withTask(turn: number, asked: Start & { prompt: string }, by: OpenedBy): Promise<Change> {
    const { start, ...question } = this.#deps.sessions.withTask(asked);
    if (!this.#deps.permissions.may('start_session', { by, hasOthersText: false })) {
      const refused = await this.#refusedBy(turn, question, { tool: 'start_session', why: WHY_ASKED.start_session });
      if (refused) return { state: 'failed', outcome: refused };
      this.#turns.claim(turn);
    }
    return this.#opened(turn, (await start()).sessionId);
  }

  async #opened(turn: number, sessionId: string): Promise<Change> {
    // Whoever has asked for something else since is not taken away from it.
    const isShown = this.#turns.isLatest(turn) && (await this.#show(sessionId));
    return { state: 'done', outcome: isShown ? 'The session is open.' : 'The session was started. It is in the list of sessions.' };
  }

  /** A window with many projects may need longer than one wait to read its lists again: the second time it has them. */
  async #show(sessionId: string): Promise<boolean> {
    const command: AppCommand = { kind: 'session', sessionId };
    const first = await openInApp(this.#deps.commands, command);
    return (first.state === 'done' ? first : await openInApp(this.#deps.commands, command)).state === 'done';
  }

  /** Why it is not to be done, or null after a yes. */
  async #refusedBy(turn: number, question: Question, { tool, why }: { tool: keyof typeof WHY_ASKED; why: string }): Promise<string | null> {
    const asked = this.#deps.confirmations().request({ sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME, tool, ...question, answers: answersFor(tool, false) }, { timeoutMs: ANSWER_MS });
    if (!asked) return 'Another question of the voice waits for you: answer that one first.';
    this.#turns.say(turn, { state: 'asks', outcome: `${why} ${this.#deps.byHand('yes')} Allow.` });
    const answer = await asked.answer;
    if (answer === 'yes') return null;
    return answer === 'no' || answer === 'timeout' ? NO_YES[answer] : 'The question was taken away: nothing was started.';
  }
}
