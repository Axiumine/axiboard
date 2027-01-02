// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A command no table knows, given to the local model: it chooses the tools,
// the code does them (voice-control.ts), and the user sees each step. What it
// says counts only as words: how an action ended is said by the app, and with
// no action the user reads that nothing was done. A few steps, each with its
// limit, and all of it ends when the user says something else.

import type { Answers } from '../../common/ipc/confirmations-api';
import type { VoiceCard, VoiceCardRow } from '../../common/ipc/voice-api';
import { messageOf } from '../../common/unknown-values';
import type { ChatMessage, ToolCall } from '../local-model/chat';
import { ModelProblem } from '../local-model/problem';
import type { LocalModel } from '../local-model/service';
import type { CallOutcome } from '../session-control';
import { cut } from './tools/for-model';
import type { Acted, Candidate, Looking, Shown, Step } from './tools/kit';
import type { VoiceConversation } from './conversation';
import type { Thing } from './find';
import type { VoiceCommand } from '../listening/listener';
import { answersFor, type SaidBy } from './levels';
import type { Message } from './message-words';
import { SYSTEM, withoutExamples } from './model-words';
import type { Change } from './turns';
import type { VoiceControl } from './voice-control';

export interface ThinkingDeps {
  model: Pick<LocalModel, 'isChosen' | 'note' | 'step' | 'warm'>;
  control: Pick<VoiceControl, 'tools' | 'call' | 'stateOf' | 'startConversation'>;
  now: () => number;
  log: { error(...args: unknown[]): void };
}

/** One of several things that may be meant: what to do once it is the one. */
export interface Choice extends Omit<Candidate, 'ref'> {
  goesOn: (audience: Audience) => Promise<void>;
}

/** What was said, and how the microphone that heard it was opened. */
export type Spoken = Pick<VoiceCommand, 'text'> & { by: SaidBy };

/** Who shows a command to the user. */
export interface Audience {
  signal: AbortSignal;
  show: (change: Change) => void;
  /** The user says which of these is meant, and it goes on from there. */
  choose: (shown: Shown, choices: readonly Choice[]) => void;
  /** What is waited for after their yes, which they can stop; null once it is over. */
  look: (looking: Looking | null) => void;
  /** Things the user can go to. */
  offer: (things: readonly Thing[]) => void;
}

const MAX_STEPS = 4;
/** What the model gets of one answer, and of all of them in a command: it has room for little more. */
const ANSWER = 5000;
const ANSWERS = 9000;
/** A question is followed by its answer soon, or it is over. */
const GOES_ON_MS = 2 * 60_000;
/** A question of the voice is open for a minute (voice-control.ts); a little more, to hear how it ended. */
const ASKED_SECONDS = 90;
const LEFT_TO_DO = 'The rest was not done: ask for it again.';
const STOPPED: Change = { state: 'done', outcome: 'Stopped: nothing more was done.' };
const TOO_MANY_STEPS = 'It took too many steps, and was left there.';

/** Of what the model read, so many of the last are named to the user. */
const SOURCES = 6;

interface Talk {
  conversation: VoiceConversation;
  messages: ChatMessage[];
  at: number;
  /** What the model has read so far, the last at the end: its words may be those of whoever wrote it. */
  sources: readonly Shown[];
  /** The user said it all: no model has a part in it. */
  isWithoutModel?: true;
}

/** What came of the calls of one step. */
interface Outcome {
  shown: Shown;
  /** The app has said how it ended: the model has nothing to add. */
  isOver: boolean;
  /** The user is to answer first. */
  isWaiting: boolean;
  error: string;
  things: readonly Thing[];
}

const nothing = (): Outcome => ({ shown: { action: '' }, isOver: false, isWaiting: false, error: '', things: [] });
/** The step a call is in: how those before it ended, for the user, and those that wait for it. */
interface Round {
  talk: Talk;
  audience: Audience;
  ended: string[];
  rest: readonly ToolCall[];
}

/** Where the words of the model may come from. */
const FROM = 'It comes from';
const rowsOf = (sources: readonly Shown[]): VoiceCardRow[] => sources.map(({ action, name = '' }) => ({ text: action, ...(name && { name }) }));
const cardOf = (sources: readonly Shown[]): VoiceCard => ({ title: FROM, isChoice: false, rows: rowsOf(sources) });
/** A card of the model's says it too, after its lines. */
const signed = (card: VoiceCard, sources: readonly Shown[]): VoiceCard => ({ ...card, rows: [...card.rows, ...rowsOf(sources).map((row) => ({ ...row, detail: FROM }))] });

const ofShown = ({ action, name = '' }: Shown): Pick<Change, 'action' | 'name'> => ({ action, name });

/** A question closed without a yes, as the user reads it: what the model is told speaks of them. */
const CLOSED: Readonly<Partial<Record<string, string>>> = { refused: 'You said no: nothing was done.', expired: 'Without your yes, nothing was done.' };

export class Thinking {
  readonly #deps: ThinkingDeps;
  /** The last command, while the next may be about it. */
  #last: Talk | null = null;
  /** The talk that was begun last, and until when what was read in it counts. */
  #talk: { conversation: VoiceConversation; until: number } | null = null;

  constructor(deps: ThinkingDeps) {
    this.#deps = deps;
  }

  isReady(): boolean {
    return this.#deps.model.isChosen();
  }

  /** The window of the voice opens: the first command does not wait for the model to be read. */
  warm(): Promise<void> {
    return this.#deps.model.warm({ system: SYSTEM, tools: this.#deps.control.tools() });
  }

  /** Over when it is done, or the user is asked. Never throws. */
  async ask(said: Spoken, audience: Audience): Promise<void> {
    const talk = this.#talkNow(said);
    const kept = { conversation: talk.conversation, until: Infinity };
    this.#talk = kept;
    audience.show({ state: 'working', outcome: `Thinking… ${this.#deps.model.note()}`.trim() });
    await this.#guarded(audience, () => this.#think(talk, audience));
    kept.until = this.#deps.now() + GOES_ON_MS;
  }

  /** How the user may say yes to a plan that is written now, by whomever: as in the talk there is, or was until a moment ago. */
  answersForPlan(): Answers {
    if (!this.#talk || this.#deps.now() >= this.#talk.until) return answersFor('approve_plan', false);
    return this.#talk.conversation.answersFor('approve_plan');
  }

  /** A message that was said word by word (message-words.ts). Nothing others wrote is in it, and the user is asked as for any other. Never throws. */
  async send(message: Message, { text, by }: Spoken, audience: Audience): Promise<void> {
    const conversation = this.#deps.control.startConversation();
    conversation.hears(text, by);
    // By its id, where that is known: another may be called so by now.
    const session = message.id === undefined ? message.session : conversation.refOf({ kind: 'session', id: message.id });
    const talk: Talk = { conversation, messages: [], at: this.#deps.now(), sources: [], isWithoutModel: true };
    await this.#guarded(audience, async () => this.#goOn(talk, audience, await this.#callAll([{ name: 'send_to_session', args: { session, text: message.text } }], talk, audience)));
  }

  async #goOn(talk: Talk, audience: Audience, came: Outcome): Promise<void> {
    if (came.isOver) return;
    if (!talk.isWithoutModel) await this.#think(talk, audience, came);
    else if (audience.signal.aborted) audience.show(STOPPED);
    else this.#says('', came, talk, audience);
  }

  async #guarded({ show, signal }: Audience, act: () => Promise<void>): Promise<void> {
    try {
      await act();
    } catch (err) {
      show(signal.aborted ? STOPPED : { state: 'failed', outcome: this.#whyNot(err) });
    }
  }

  /** The one that ended with words of the model's a moment ago, or a new one: a text others wrote is not carried on for long. */
  #talkNow({ text, by }: Spoken): Talk {
    const now = this.#deps.now();
    const last = this.#last && now - this.#last.at < GOES_ON_MS ? this.#last : null;
    this.#last = null;
    const talk = last ?? { conversation: this.#deps.control.startConversation(), messages: [{ role: 'system', content: SYSTEM }], at: now, sources: [] };
    talk.conversation.hears(text, by);
    talk.messages.push({ role: 'user', content: text });
    return talk;
  }

  async #think(talk: Talk, audience: Audience, begun = nothing()): Promise<void> {
    const { control, model } = this.#deps;
    let before = begun;
    for (let step = 0; step < MAX_STEPS; step += 1) {
      const { text, calls, isCut } = await model.step({ messages: talk.messages, tools: control.tools() }, audience.signal);
      if (audience.signal.aborted) {
        audience.show(STOPPED);
        return;
      }
      talk.messages.push({ role: 'assistant', content: text, calls });
      if (calls.length === 0) {
        this.#says(isCut ? `${text}…` : text, before, talk, audience);
        this.#last = { ...talk, at: this.#deps.now() };
        return;
      }
      before = await this.#callAll(
        calls.map(({ name, args }) => ({ name, args: withoutExamples(args, talk.messages) })),
        talk,
        audience,
      );
      if (before.isOver) return;
    }
    audience.show({ state: 'failed', outcome: TOO_MANY_STEPS });
  }

  /** The last words of the model, after what it read or found, or after nothing at all. What others wrote never passes for the app's: the user sees where it comes from. */
  #says(text: string, { shown, error, things }: Outcome, { sources }: Talk, { show, offer }: Audience): void {
    const words = text.trim();
    // The one thing that was read just now is named by the turn itself.
    const isNamed = sources.length === 1 && shown.action !== '';
    const card = sources.length > 0 && !isNamed ? cardOf(sources) : null;
    if (error) show({ ...ofShown(shown), state: 'failed', outcome: error });
    else if (things.length > 0) offer(things);
    else if (shown.action) show({ ...ofShown(shown), state: 'done', outcome: words || 'Nothing was found.', card });
    else show({ state: words.endsWith('?') ? 'asks' : 'unknown', outcome: `${words} Nothing was done.`.trim(), card });
  }

  /** The calls of one step, in their order. One that asks the user something holds those after it. */
  async #callAll(calls: readonly ToolCall[], talk: Talk, audience: Audience): Promise<Outcome> {
    let last = nothing();
    const ended: string[] = [];
    const things: Thing[] = [];
    let isOver = true;
    for (const [index, call] of calls.entries()) {
      if (audience.signal.aborted) {
        audience.show(ended.length > 0 ? { outcome: [...ended, LEFT_TO_DO].join(' ') } : STOPPED);
        return { ...last, isOver: true };
      }
      last = await this.#call(call, { talk, audience, ended, rest: calls.slice(index + 1) });
      if (last.isWaiting) return last;
      things.push(...last.things);
      isOver &&= last.isOver;
    }
    shorten(talk.messages);
    return { ...last, isOver, things };
  }

  /** One call, shown to the user as it goes on. */
  async #call({ name, args }: ToolCall, round: Round): Promise<Outcome> {
    const {
      talk: { conversation, messages },
      audience,
      ended,
      rest,
    } = round;
    const came = nothing();
    const asked: string[] = [];
    const onStep = (step: Step): void => {
      if (step.is === 'begun') {
        came.shown = step.shown;
        audience.show({ ...ofShown(step.shown), state: 'working', outcome: ended.join(' '), card: null });
      } else if (step.is === 'looks' || step.is === 'looked') {
        audience.look(step.is === 'looks' ? step : null);
      } else if (step.is === 'done') {
        this.#done(step.acted, came, round);
      } else {
        came.isOver = true;
        came.isWaiting = true;
        if (step.is === 'asked') asked.push(step.requestId);
        else audience.choose(came.shown, this.#choices({ name, rest }, round.talk, step));
      }
    };
    conversation.worksUntil(audience.signal);
    const outcome = await this.#deps.control.call(name, args, conversation, onStep);
    for (const requestId of asked) this.#waitFor(requestId, came.shown, round);
    if (!outcome.ok) came.error = outcome.error;
    messages.push({ role: 'tool', name, content: written(outcome) });
    return came;
  }

  /** What was read, or found, is for the model to go on from; the rest is over, and said by the app. */
  #done({ outcome, card, things }: Acted, came: Outcome, { talk, audience, ended }: Round): void {
    came.things = things ?? [];
    came.isOver = outcome !== undefined && things === undefined;
    if (!came.isOver) {
      const { action, name } = came.shown;
      talk.sources = [...talk.sources.filter((source) => source.action !== action || source.name !== name), came.shown].slice(-SOURCES);
      return;
    }
    ended.push(String(outcome));
    audience.show({ ...ofShown(came.shown), state: 'done', outcome: ended.join(' '), card: card ? signed(card, talk.sources) : null });
  }

  /** Once the user has said which one, the same call is made with it, then those after it, and the model goes on from what they give. */
  #choices({ name, rest }: { name: string; rest: readonly ToolCall[] }, talk: Talk, { candidates, withChosen }: Step & { is: 'several' }): Choice[] {
    return candidates.map(({ ref, ...candidate }) => ({
      ...candidate,
      goesOn: (audience) =>
        this.#guarded(audience, async () => {
          talk.conversation.userChose(ref);
          const calls = [{ name, args: { ...withChosen(ref) } }, ...rest];
          talk.messages.push({ role: 'assistant', content: '', calls });
          await this.#goOn(talk, audience, await this.#callAll(calls, talk, audience));
        }),
    }));
  }

  /** The question is in front of the user: what they answer is shown when it comes, whatever is said meanwhile. */
  #waitFor(requestId: string, shown: Shown, { talk: { conversation }, audience: { show }, ended, rest }: Round): void {
    const more = rest.length > 0 ? [LEFT_TO_DO] : [];
    show({ ...ofShown(shown), state: 'asks', outcome: [...ended, 'It waits for your answer: the question is on the screen.', ...more].join(' ') });
    this.#deps.control
      .stateOf(requestId, conversation, { seconds: ASKED_SECONDS })
      .then((request) => {
        // One that was done has said so itself.
        if (request.status !== 'done') show({ state: request.status === 'failed' ? 'failed' : 'done', outcome: [...ended, CLOSED[request.status] ?? request.message].join(' ') });
      })
      .catch((err: unknown) => {
        this.#deps.log.error('[voice] could not hear how a question ended', messageOf(err));
      });
  }

  #whyNot(err: unknown): string {
    if (err instanceof ModelProblem) return err.forUser;
    this.#deps.log.error('[voice] the model failed:', err);
    return 'Something went wrong, and nothing more was done.';
  }
}

/** An answer as the model reads it. */
function written(outcome: CallOutcome): string {
  if (!outcome.ok) return `Error: ${outcome.error}`;
  return cut('text' in outcome ? outcome.text : JSON.stringify(outcome.value), ANSWER);
}

/** The oldest answers leave their place to the last ones. */
function shorten(messages: ChatMessage[]): void {
  let room = ANSWERS;
  for (const [index, message] of [...messages.entries()].reverse()) {
    if (message.role !== 'tool') continue;
    room -= message.content.length;
    if (room < 0) messages[index] = { ...message, content: '(left out: it was too long)' };
  }
}
