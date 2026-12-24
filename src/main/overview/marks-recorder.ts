// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Records when each session finishes a turn and when it asks something (visits.ts, SessionMarks), from the events every
// CLI's signals become (app/session-signals.ts). The alerts follow the same events (session-alerts.ts), but say less:
// what the settings leave out, what someone looks at and what was set aside is recorded here all the same.
//
// - A turn is over when the CLI stops working and asks nothing. One the user stopped with Escape ends the same way, and
//   nothing tells them apart; one cut by Stop session, or by a CLI that goes while it works, is not recorded.
// - A question is the CLI's own. Axiboard's (confirmations) and the changes to review have lists with their times. The
//   end of its terminal is no answer: the CLI may be taken back, or resumed, with the question still open.
// - A plain terminal has no turns.
import { messageOf } from '../../common/unknown-values';
import { CONFIRM_PREFIX } from '../alert-words';
import { FINISHED_DELAY_MS } from '../session-alerts';
import { askedKindOf } from './asked-kind';
import { liveSessionIn } from './project-sessions';
import { QuestionHeard, wayOf, type AskingSession } from './question-heard';
import type { SessionMarks } from './visits';

export interface MarkedSession extends AskingSession {
  realSessionId?: string | null;
  isPlainTerminal?: boolean;
  /** The user stops the session: what its CLI says from then on is its end. */
  stopRequested?: boolean;
  _openedAt?: number | null;
  _cliTitle?: string | null;
  _needsAttention?: boolean;
}

export interface MarksRecorderDeps {
  marks: Pick<SessionMarks, 'finished' | 'asked' | 'answered' | 'rekey'>;
  live: ReadonlyMap<string, MarkedSession>;
  /** Whether the lists have a conversation with this id. */
  isListed: (sessionId: string) => boolean;
  /** A mark of the session was written. */
  changed: (sessionId: string) => void;
  now: () => number;
  warn: (message: string) => void;
}

export interface MarksRecorder {
  /** Every event of the app comes here. */
  hear(channel: string, args: readonly unknown[]): void;
  /** The sessions whose turn ended a moment ago, with no mark of it yet. */
  ending(): string[];
  /** The turns that these ended leave no mark: their project is deleted, and what is kept of them with it. */
  drop(sessionIds: readonly string[]): void;
}

/** A turn that ended, until it is known that nothing follows. */
interface Ending {
  sessionId: string;
  at: number;
  timer: ReturnType<typeof setTimeout>;
}

const asksItself = ({ _titleAttention, _needsAttention }: MarkedSession): boolean => Boolean(_titleAttention) || Boolean(_needsAttention);

class Recorder implements MarksRecorder {
  readonly #deps: MarksRecorderDeps;
  readonly #endings = new Map<string, Ending>();
  readonly #heard = new QuestionHeard();
  readonly #routes = new Map<string, (sessionId: string, args: readonly unknown[]) => void>([
    ['terminal-notification', (id, [, words, kind]) => { this.#noticed(id, typeof words === 'string' ? words : '', kind); }],
    ['cli-busy-state', (id, [, isBusy]) => { this.#worked(id, isBusy === true); }],
    ['process-exited', (id) => { this.#heard.forget(id); }],
    ['session-detected', (id, [, newId]) => { this.#renamed(id, newId); }],
    ['session-forked', (id, [, newId]) => { this.#renamed(id, newId); }],
  ]);

  constructor(deps: MarksRecorderDeps) {
    this.#deps = deps;
  }

  hear(channel: string, args: readonly unknown[]): void {
    const [id] = args;
    if (typeof id === 'string' && id) this.#routes.get(channel)?.(id, args);
  }

  ending(): string[] {
    return [...this.#endings.keys()];
  }

  drop(sessionIds: readonly string[]): void {
    for (const id of sessionIds) this.#dropEnding(id);
  }

  /** The live session of a CLI. */
  #cliOf(id: string): MarkedSession | undefined {
    const session = liveSessionIn(this.#deps.live, id);
    return session?.isPlainTerminal ? undefined : session;
  }

  #noticed(id: string, words: string, said: unknown): void {
    const session = this.#cliOf(id);
    // One of Axiboard's own is no question of the CLI's, which may have one open at the same time.
    if (!session || words.startsWith(CONFIRM_PREFIX)) return;
    const isAnswer = said === 'answered';
    if (asksItself(session)) {
      if (!isAnswer) this.#asked(id, session, words, said === 'attention');
    } else if (isAnswer) this.#answered(id);
    else this.#heard.ahead(id, { kind: askedKindOf(words, session._cliTitle), at: this.#deps.now() });
  }

  /** A CLI stops working a moment before it says that it asks. What it asks may come before that, or later in a notice. */
  #asked(id: string, session: MarkedSession, words: string, isRaised: boolean): void {
    this.#dropEnding(id);
    const kind = askedKindOf(words, session._cliTitle);
    const question = this.#heard.tell(id, { way: wayOf(session, isRaised, kind), kind, at: this.#deps.now() });
    this.#tell(id, this.#deps.marks.asked(id, { ...question, openedAt: session._openedAt ?? 0 }));
  }

  #answered(id: string): void {
    this.#heard.forget(id);
    this.#tell(id, this.#deps.marks.answered(id));
  }

  #worked(id: string, isBusy: boolean): void {
    const session = this.#cliOf(id);
    if (!session) return;
    this.#dropEnding(id);
    if (asksItself(session)) return;
    if (isBusy) this.#answered(id);
    else if (!session.stopRequested) this.#endSoon(id);
  }

  #renamed(id: string, newId: unknown): void {
    if (typeof newId !== 'string' || !newId) return;
    const isListed = this.#deps.isListed(id);
    this.#heard.rename(id, newId);
    const ending = this.#endings.get(id);
    if (ending && !isListed) {
      this.#endings.delete(id);
      this.#endings.set(newId, Object.assign(ending, { sessionId: newId }));
    }
    this.#tell(newId, this.#deps.marks.rekey(id, newId, isListed));
  }

  /** The end of a turn waits a moment: a CLI between two steps stops and goes on, and one that asks says so after it stops. */
  #endSoon(sessionId: string): void {
    const ending: Ending = { sessionId, at: this.#deps.now(), timer: setTimeout(() => { this.#end(ending); }, FINISHED_DELAY_MS) };
    ending.timer.unref();
    this.#endings.set(sessionId, ending);
  }

  #end({ sessionId, at }: Ending): void {
    this.#endings.delete(sessionId);
    try {
      this.#tell(sessionId, this.#deps.marks.finished(sessionId, at));
    } catch (error) {
      this.#deps.warn(`the end of a turn of session ${sessionId} was not recorded: ${messageOf(error)}`);
    }
  }

  #dropEnding(id: string): void {
    clearTimeout(this.#endings.get(id)?.timer);
    this.#endings.delete(id);
  }

  #tell(id: string, hasChanged: boolean): void {
    if (hasChanged) this.#deps.changed(id);
  }
}

export function createMarksRecorder(deps: MarksRecorderDeps): MarksRecorder {
  return new Recorder(deps);
}
