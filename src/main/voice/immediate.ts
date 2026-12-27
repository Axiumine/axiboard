// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where everything said or typed to the voice comes in. In this order, always:
// a decision about what is open (spoken-control.ts), then a command of the
// grammar, then "not understood", which does nothing. A command is done at once
// when one thing alone can be meant by it (meaning.ts); when there are more, or
// none, the user is asked. Nothing is ever chosen for them, and what is said
// after a command that is still being looked up takes its place.

import type { AppCommand } from '../../common/shortcuts/app-commands';
import type { VoiceCardRow, VoiceTurn } from '../../common/ipc/voice-api';
import type { AppCommandAnswer } from '../app/app-commands';
import type { OpenedBy } from '../listening/listener';
import type { Confirmations } from '../manage/confirmations';
import type { AtOnce } from './at-once';
import { Refusal } from '../session-control-messages';
import { wordsOf } from './heard-words';
import { answersFor } from './levels';
import { goTo, meaningOf, type Doable, type Meaning, type MeaningDeps, type Start } from './meaning';
import { messageToSession, type Message, type Told } from './message-words';
import { LIST_MS } from './offered-list';
import type { Heard, SpokenControl } from './spoken-control';
import type { Audience, Choice, Spoken, Thinking } from './thinking';
import { Turns, type Change } from './turns';
import type { Permissions } from './permissions';
import { controlIn } from './vocabulary';
import { VOICE_ID, VOICE_NAME } from './voice-id';
import { NotStarted, type VoiceSessions } from './voice-sessions';
import type { Looking } from './tools/kit';

export interface ImmediateDeps extends MeaningDeps {
  spoken: Pick<SpokenControl, 'hear' | 'list' | 'changeBoard'>;
  commands: { run(command: AppCommand): Promise<AppCommandAnswer> };
  sessions: Pick<VoiceSessions, 'empty'>;
  /** What needs no question, by how it was heard. */
  atOnce: Pick<AtOnce, 'may'>;
  permissions: Pick<Permissions, 'may'>;
  confirmations: () => Pick<Confirmations, 'request'>;
  /** The model that is given what no table knows, when there is one. */
  thinking: Pick<Thinking, 'isReady' | 'ask' | 'send'>;
  /** How something is said with the microphone opened by hand (common/shortcuts/say-by-hand.ts). */
  byHand: (what: string) => string;
  /** Brings in front of the user what waits for their answer. */
  showWhatWaits: () => void;
  changed: (turns: VoiceTurn[]) => void;
  log: { error(...args: unknown[]): void };
}

const ANSWER_MS = 60_000;
/** How many of a list there is a number for. */
const SHOWN = 9;
const NO_YES = { no: 'You said no: nothing was started.', timeout: 'There was no answer in time: nothing was started.' } as const;

/** Why an empty session is asked about. */
const WHY_ASKED = { start_empty_session_in_worktree: 'It makes a new worktree.', start_more_empty_sessions: 'With the name alone, one is opened every five minutes.' } as const;

/** After these nothing that was asked before is still wanted: a list to choose from, or what the model is at. */
const ENDS = new Set<Heard['did']>(['withdrawn', 'stopped', 'left-thinking', 'thinking']);
const NOTHING_CHOSEN = 'Nothing was chosen.';

/** What the same words may be for. */
interface Way {
  action: string;
  name: string;
  where: string;
  at?: number;
  does: () => Promise<void>;
}
/** What a list is made of: a command, what the model asked about, or what the words are for. */
type Offered = Doable | ({ action: string } & Choice) | Way;

/** The lines of a list; two that read the same say when each was used last. */
function rowsOf(from: readonly Offered[]): VoiceCardRow[] {
  const wordsOfRow = ({ action, name, where }: Offered): string => JSON.stringify([action, name, where]);
  const isTwin = (doable: Offered): boolean => from.some((other) => other !== doable && wordsOfRow(other) === wordsOfRow(doable));
  return from.map((doable) => ({
    text: doable.action,
    ...(doable.name && { name: doable.name }),
    ...(doable.where && { detail: doable.where }),
    ...(doable.at && isTwin(doable) && { at: doable.at }),
  }));
}

export class Immediate {
  readonly #deps: ImmediateDeps;
  readonly #turns: Turns;
  /** The list on the screen, and the turn it is of. */
  #list: { turn: number; from: readonly Offered[]; timer: NodeJS.Timeout } | null = null;
  /** The last turn that asked for something, or took it back. */
  #latest = 0;
  /** Ends the model's work on a turn; null when it has none. */
  #thinking: AbortController | null = null;
  /** What is waited for after a yes: only a stop ends it, not what is said next. */
  #looking: Looking | null = null;

  /** How the microphone was opened for what was said last. */
  by: OpenedBy = 'hand';

  constructor(deps: ImmediateDeps) {
    this.#deps = deps;
    this.#turns = new Turns(deps.changed);
  }

  /** What was said and what came of it, the newest last. */
  turns(): VoiceTurn[] {
    return this.#turns.list();
  }

  /** What was said or typed, which began at `startedAt`. Over when it is done, or the user is asked. Never throws. */
  async said(text: string, startedAt: number, by: OpenedBy): Promise<void> {
    this.by = by;
    const turn = this.#turns.begin(text);
    await this.#guarded(turn, async () => {
      const heard = await this.#deps.spoken.hear(text, startedAt, by);
      if (!heard) return this.#isStop(text) ? this.#stopped(turn) : this.#command(turn, { text, by });
      this.#turns.change(turn, wordsOf(heard.did, heard));
      if (heard.did === 'which-plan') return this.#whichPlan(turn, { text, by });
      if (heard.did === 'look-first' || heard.did === 'by-hand') this.#deps.showWhatWaits();
      if (ENDS.has(heard.did)) this.#follow(turn);
      return heard.did === 'picked' ? this.#pick(turn, heard.place) : undefined;
    });
  }

  /** The user clicked a line of the list of a turn. */
  async pick(turn: number, place: number): Promise<void> {
    if (this.#list?.turn !== turn || !this.#deps.spoken.list.count()) return;
    await this.#guarded(turn, () => this.#pick(turn, place));
  }

  /** A page shows all of the list of a turn, or does not any more. */
  listInSight(turn: number, page: number, isInSight: boolean): void {
    if (this.#list?.turn === turn) this.#deps.spoken.list.inSight(page, isInSight);
  }

  /** Nothing is to be chosen any more: something else was asked for, or the window that listed it was closed. */
  dropList(): void {
    this.#deps.spoken.list.offer(0);
    this.#closeList(NOTHING_CHOSEN);
  }

  // --- What the words mean ---

  async #command(turn: number, said: Spoken): Promise<void> {
    const { text } = said;
    this.#follow(turn);
    const { found, isClear, near, why } = this.#leftToTheModel(await meaningOf(text, this.#deps));
    const told = await this.#toldIn(text, [...found, ...near]);
    if (this.#latest !== turn) {
      this.#turns.change(turn, { state: 'done', outcome: 'Not done: something else was said after it.' });
      return;
    }
    const only = found.length === 1 ? found.at(0) : undefined;
    if (only && isClear) await this.#do(turn, only, said.by);
    else if (found.length) this.#offer(turn, only ? 'Is this what you want?' : 'Which one?', found);
    else if (near.length) this.#offer(turn, `Nothing is called just that. Did you mean ${near.length === 1 ? 'this' : 'one of these'}?`, near);
    else if (told) await this.#tell(turn, said, told);
    else await this.#inNoTable(turn, said, why);
  }

  /** What is only near is for the user to choose, but where more was said: with a model, that is given the whole sentence. */
  #leftToTheModel(meaning: Meaning): Meaning {
    return meaning.saysMore && this.#deps.thinking.isReady() ? { ...meaning, near: [] } : meaning;
  }

  /** What there is by a name comes before a message. */
  async #toldIn(text: string, known: readonly Doable[]): Promise<Told | null> {
    return known.length > 0 ? null : messageToSession(text, this.#deps.finder);
  }

  /** The rest is for the model, when there is one. */
  async #inNoTable(turn: number, said: Spoken, why: string): Promise<void> {
    const { thinking } = this.#deps;
    if (thinking.isReady()) await this.#think(turn, (audience) => thinking.ask(said, audience));
    else this.#notUnderstood(turn, why);
  }

  /** What is told to a session needs no model. */
  async #tell(turn: number, said: Spoken, told: Told): Promise<void> {
    const send = (message: Message): Promise<void> => this.#think(turn, (audience) => this.#deps.thinking.send(message, said, audience));
    if (told.is === 'message') await send(told.message);
    else if (told.is === 'several')
      this.#offer(
        turn,
        'Which session is it for?',
        told.choices.map(({ message, ...session }) => ({ action: 'Write to', ...session, does: () => send(message) })),
      );
    else this.#turns.change(turn, { state: 'asks', outcome: `What do you want to say to “${told.name}”? Say it in the same sentence, after the name. Nothing was sent.` });
  }

  /** The plan on the board is written again whole: where the words may be for the project too, the user says which. */
  async #whichPlan(turn: number, said: Spoken): Promise<void> {
    this.#follow(turn);
    const { finder, projectInFront, spoken, thinking } = this.#deps;
    const here = await projectInFront();
    const { name = '' } = finder.projects().find(({ id }) => id === here) ?? {};
    const board: Way = {
      action: 'Change the plan on the board',
      name: '',
      where: '',
      does: () => {
        const heard = spoken.changeBoard(said.text);
        this.#turns.change(turn, wordsOf(heard.did, heard));
        return Promise.resolve();
      },
    };
    const project: Way = { action: name ? 'Do it in the project' : 'Do it outside the board', name, where: '', does: () => this.#command(turn, said) };
    // With no model nobody could do the second.
    this.#offer(turn, 'What is it for?', thinking.isReady() ? [board, project] : [board]);
  }

  /** What was asked before, and is not done yet, gives way to this turn. */
  #follow(turn: number): void {
    this.#latest = turn;
    this.#thinking?.abort();
    this.dropList();
  }

  // --- What the model makes of it ---

  /** The model leaves what it is at, and nothing is waited for any more. What was done already stays done. */
  stopThinking(): void {
    this.#thinking?.abort();
    this.#looking?.stop.abort();
  }

  /** A "stop" with nothing open is for the model that is at work, and never one for it to understand: it could stop a session. */
  #isStop(text: string): boolean {
    const kind = controlIn(text)?.kind;
    return (this.#looking !== null || this.#deps.thinking.isReady()) && (kind === 'stop' || kind === 'cancel');
  }

  #stopped(turn: number): Promise<void> {
    const wasAtWork = this.#thinking !== null || this.#looking !== null;
    this.stopThinking();
    this.#follow(turn);
    this.#turns.change(turn, wasAtWork ? { state: 'done', outcome: 'Stopped.' } : { state: 'unknown', outcome: 'There is nothing to stop. Nothing was done.' });
    return Promise.resolve();
  }

  /** What the model does for a turn is shown in it, and ends when the user says something else. */
  async #think(turn: number, act: (audience: Audience) => Promise<void>): Promise<void> {
    const mine = new AbortController();
    this.#thinking = mine;
    this.#turns.change(turn, { isThinking: true });
    // It never throws: what goes wrong is told in the turn.
    await act({
      signal: mine.signal,
      show: (change) => {
        this.#turns.change(turn, change);
      },
      choose: ({ action }, choices) => {
        this.#offer(
          turn,
          'Which one?',
          choices.map((choice) => ({ ...choice, action })),
        );
      },
      look: (looking) => {
        this.#looking = looking;
        this.#turns.change(turn, looking ? { state: 'working', outcome: looking.at, isThinking: true } : { isThinking: false });
      },
      offer: (things) => {
        this.#offer(turn, 'This is what there is by that name. Which one do you want to open?', things.map(goTo));
      },
    });
    this.#turns.change(turn, { isThinking: false });
    if (this.#thinking === mine) this.#thinking = null;
  }

  /** Nothing is done: where what no table knows ends up, or what is called as nothing is, when there is no model. */
  #notUnderstood(turn: number, why: string): void {
    this.#turns.change(turn, { state: 'unknown', outcome: `${why} Nothing was done.` });
  }

  // --- The list to choose from ---

  #offer(turn: number, title: string, all: readonly Offered[]): void {
    const from = all.slice(0, SHOWN);
    const timer = setTimeout(() => {
      this.#closeList('There was no answer in time: nothing was chosen.');
    }, LIST_MS).unref();
    this.#list = { turn, from, timer };
    const isToOpen = from.every((offered) => 'opens' in offered);
    this.#deps.spoken.list.offer(from.length, isToOpen);
    const isOne = from.length === 1;
    const what = isOne ? 'yes' : 'its number';
    const how = isToOpen && !isOne ? `Say ${what}, or click` : this.#deps.byHand(what);
    const more = all.length > SHOWN ? ` The first ${SHOWN} of ${all.length} are here: say more of the name for another.` : '';
    this.#turns.change(turn, {
      state: 'asks',
      outcome: `${how} it.${more}`,
      card: { title, isChoice: true, rows: rowsOf(from) },
    });
  }

  async #pick(turn: number, place: number): Promise<void> {
    const chosen = this.#list?.from[place - 1];
    if (!chosen) return;
    this.#deps.spoken.list.offer(0);
    this.#latest = turn;
    this.#turns.bringLast(turn);
    this.#closeList(`Number ${place} was chosen.`);
    // With the app's name alone nothing is chosen that starts (spoken-control.ts).
    await this.#do(turn, chosen, 'hand');
  }

  /** The list is no longer there to choose from. */
  #closeList(outcome: string): void {
    if (!this.#list) return;
    clearTimeout(this.#list.timer);
    this.#turns.change(this.#list.turn, { state: 'done', card: null, outcome });
    this.#list = null;
  }

  // --- Doing it ---

  async #do(turn: number, doable: Offered, by: OpenedBy): Promise<void> {
    this.#turns.change(turn, { action: doable.action, name: doable.name, outcome: '', state: 'working', card: null });
    if ('does' in doable) return doable.does();
    if ('goesOn' in doable) {
      await this.#think(turn, (audience) => doable.goesOn(audience));
      return;
    }
    this.#turns.change(turn, 'opens' in doable ? await this.#open(doable.opens) : await this.#start(turn, doable.starts, by));
  }

  async #open(command: AppCommand): Promise<Change> {
    const answer = await this.#deps.commands.run(command);
    if (answer.outcome === 'done') return { state: 'done', outcome: 'Done.' };
    return { state: 'failed', outcome: answer.outcome === 'refused' ? `The voice does not do this. ${answer.why}` : 'It could not be shown now: there is nothing here to do it on, or something is open that waits for you.' };
  }

  /** As many as the user asks for: only a model has a limit, and the app's name alone. One that makes a worktree is asked about, as it changes the repository. */
  async #start(turn: number, asked: Start, by: OpenedBy): Promise<Change> {
    const { start, makesWorktree, ...question } = this.#deps.sessions.empty(asked);
    const { atOnce, permissions } = this.#deps;
    const action = makesWorktree ? 'start_empty_session_in_worktree' : 'start_more_empty_sessions';
    if (!permissions.may(action, { by, hasOthersText: false }) && (makesWorktree || !atOnce.may('start_empty_session', by))) {
      const refused = await this.#refusedBy(turn, question, action);
      if (refused) return { state: 'failed', outcome: refused };
      // The yes was for this.
      this.#latest = turn;
    }
    const { sessionId } = await start();
    // Whoever has asked for something else since is not taken away from it.
    const isShown = this.#latest === turn && (await this.#show(sessionId));
    return { state: 'done', outcome: isShown ? 'The session is open.' : 'The session was started. It is in the list of sessions.' };
  }

  /** A window with many projects may need longer than one wait to read its lists again: the second time it has them. */
  async #show(sessionId: string): Promise<boolean> {
    const command: AppCommand = { kind: 'session', sessionId };
    const first = await this.#open(command);
    return (first.state === 'done' ? first : await this.#open(command)).state === 'done';
  }

  /** Why it is not to be done, or null after a yes. */
  async #refusedBy(turn: number, question: Omit<ReturnType<VoiceSessions['empty']>, 'start' | 'makesWorktree'>, tool: keyof typeof WHY_ASKED): Promise<string | null> {
    const asked = this.#deps.confirmations().request({ sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME, tool, ...question, answers: answersFor(tool, false) }, { timeoutMs: ANSWER_MS });
    if (!asked) return 'Another question of the voice waits for you: answer that one first.';
    this.#turns.change(turn, { state: 'asks', outcome: `${WHY_ASKED[tool]} ${this.#deps.byHand('yes')} Allow.` });
    const answer = await asked.answer;
    if (answer === 'yes') return null;
    return answer === 'no' || answer === 'timeout' ? NO_YES[answer] : 'The question was taken away: nothing was started.';
  }

  async #guarded(turn: number, act: () => Promise<void>): Promise<void> {
    try {
      await act();
    } catch (err) {
      this.#turns.change(turn, { state: 'failed', outcome: this.#whyNot(err) });
    }
  }

  /** In words for the user. Never what was said, in the log. */
  #whyNot(err: unknown): string {
    if (err instanceof NotStarted) return `${err.message} ${err.why}`.trim();
    if (err instanceof Refusal) return err.message;
    this.#deps.log.error('[voice] a command failed:', err);
    return 'Something went wrong, and it was not done.';
  }
}
