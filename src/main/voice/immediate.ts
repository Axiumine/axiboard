// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where everything said or typed to the voice comes in. In this order, always:
// a decision about what is open (spoken-control.ts), then a command of the
// grammar, then "not understood", which does nothing. A command is done at once
// when one thing alone can be meant by it; when there are more, or none, the
// user is asked. Nothing is ever chosen for them.

import type { AppCommand } from '../../common/shortcuts/app-commands';
import type { VoiceTurn } from '../../common/ipc/voice-api';
import type { AppCommandAnswer } from '../app/app-commands';
import type { Confirmations } from '../manage/confirmations';
import { Refusal } from '../session-control-messages';
import { CLI_NAMES } from '../session-starts';
import type { Finder, Thing } from './find';
import { readingsOf, type Kind, type Reading, type Said } from './grammar';
import { wordsOf } from './heard-words';
import { answersFor } from './levels';
import { TABS } from './places';
import type { SpokenControl } from './spoken-control';
import { Turns, type Change } from './turns';
import { VOICE_ID, VOICE_NAME } from './voice-id';
import { NotStarted, type VoiceSessions } from './voice-sessions';

export interface ImmediateDeps {
  spoken: Pick<SpokenControl, 'hear' | 'offer'>;
  commands: { run(command: AppCommand): Promise<AppCommandAnswer> };
  sessions: Pick<VoiceSessions, 'empty'>;
  confirmations: () => Pick<Confirmations, 'request'>;
  finder: Pick<Finder, 'find' | 'projects'>;
  /** Brings in front of the user what waits for their answer. */
  showWhatWaits: () => void;
  /** The project the user is in, or the one of the session in front of them. */
  projectInFront: () => Promise<string | null>;
  changed: (turns: VoiceTurn[]) => void;
  log: { error(...args: unknown[]): void };
}

type Start = Parameters<VoiceSessions['empty']>[0];
/** What a command may have meant, ready to be done. */
type Doable = { action: string; where: string } & ({ opens: AppCommand } | { starts: Start });
/** 'sure': the words say just this. 'likely': a part of its name. 'near': only to ask about. */
type Meant = Record<'sure' | 'likely' | 'near', Doable[]>;

const ANSWER_MS = 60_000;
/** How many of a list there is a number for. */
const SHOWN = 9;
const NO_YES = { no: 'You said no: nothing was started.', timeout: 'There was no answer in time: nothing was started.' } as const;

const none = (): Meant => ({ sure: [], likely: [], near: [] });
const sure = (...doables: Doable[]): Meant => ({ ...none(), sure: doables });
const keyOf = (doable: Doable): string => JSON.stringify('opens' in doable ? doable.opens : doable.starts);
const allOf = (meant: readonly Meant[], how: keyof Meant): Doable[] => [...new Map(meant.flatMap(each => each[how]).map(doable => [keyOf(doable), doable])).values()];

const goTo = ({ name, where, opens }: Thing): Doable => ({ action: `Go to ${name}`, where, opens });

export class Immediate {
  readonly #deps: ImmediateDeps;
  readonly #turns: Turns;
  /** The list on the screen, and the turn it is of. */
  #list: { turn: number; from: readonly Doable[] } | null = null;

  constructor(deps: ImmediateDeps) {
    this.#deps = deps;
    this.#turns = new Turns(deps.changed);
  }

  /** What was said and what came of it, the newest last. */
  turns(): VoiceTurn[] {
    return this.#turns.list();
  }

  /** What was said or typed, which began at `startedAt`. Over when it is done, or the user is asked. Never throws. */
  async said(text: string, startedAt: number): Promise<void> {
    const turn = this.#turns.begin(text);
    await this.#guarded(turn, async () => {
      const heard = await this.#deps.spoken.hear(text, startedAt);
      if (!heard) return this.#command(turn, text);
      this.#turns.change(turn, wordsOf(heard.did, heard));
      if (heard.did === 'look-first') this.#deps.showWhatWaits();
      if (heard.did === 'withdrawn' || heard.did === 'stopped') this.#closeList();
      return heard.did === 'picked' ? this.#pick(turn, heard.place) : undefined;
    });
  }

  /** The user clicked a line of the list of a turn. */
  async pick(turn: number, place: number): Promise<void> {
    if (this.#list?.turn !== turn) return;
    this.#deps.spoken.offer(0);
    await this.#guarded(turn, () => this.#pick(turn, place));
  }

  // --- What the words mean ---

  async #command(turn: number, text: string): Promise<void> {
    this.#deps.spoken.offer(0);
    this.#closeList();
    const readings = readingsOf(text);
    const here = readings.length ? await this.#deps.projectInFront() : null;
    const meant = await Promise.all(readings.map(reading => this.#meantBy(reading, here)));
    const sureOnes = allOf(meant, 'sure');
    const found = sureOnes.length ? sureOnes : allOf(meant, 'likely');
    const only = found.length === 1 ? found.at(0) : undefined;
    if (only) await this.#do(turn, only);
    else if (found.length) this.#offer(turn, 'Which one?', found);
    else this.#notUnderstood(turn, readings, allOf(meant, 'near'));
  }

  /** Nothing is done: the only place where what no table knows ends up, or what is called as nothing is. */
  #notUnderstood(turn: number, readings: readonly Reading[], near: readonly Doable[]): void {
    if (near.length) {
      this.#offer(turn, 'Nothing is called just that. Did you mean one of these?', near);
      return;
    }
    this.#turns.change(turn, { state: 'unknown', outcome: `${whyUnknown(readings)} Nothing was done.` });
  }

  async #meantBy(reading: Reading, here: string | null): Promise<Meant> {
    switch (reading.do) {
      case 'place': return sure({ action: `Open ${reading.place.label}`, where: '', opens: reading.place.command });
      case 'start': return this.#inProject(reading.project, here, project => ({
        action: ['New', ...(reading.cli ? [CLI_NAMES[reading.cli]] : []), 'session in', project.name].join(' '), where: '', starts: { project: project.id, ...(reading.cli && { cli: reading.cli }) },
      }));
      case 'tab': return this.#inProject(reading.project, here, project => ({
        action: `Open ${TABS[reading.tab].label} of ${project.name}`, where: '', opens: { kind: 'project', projectId: project.id, tab: reading.tab },
      }));
      case 'go': return this.#named(reading, here);
    }
  }

  async #named({ kind, name }: { kind?: Kind; name: Said }, here: string | null): Promise<Meant> {
    const { same, part, near } = await this.#deps.finder.find({ names: name.names, kinds: kind ? [kind] : ['project', 'session'], projectId: here });
    // With nothing that says it is a name, a part of one is only asked about.
    return { sure: same.map(goTo), likely: kind ? part.map(goTo) : [], near: (kind ? near : part).map(goTo) };
  }

  /** The same thing in the project that is named, or in the one in front of the user; with neither, each project is a choice. */
  async #inProject(named: Said | undefined, here: string | null, of: (project: Thing) => Doable): Promise<Meant> {
    const { finder } = this.#deps;
    if (!named) {
      const projects = finder.projects();
      const front = projects.find(({ id }) => id === here);
      return sure(...(front ? [front] : projects).map(of));
    }
    const { same, part, near } = await finder.find({ names: named.names, kinds: ['project'], projectId: here });
    return named.isExact ? sure(...same.map(of)) : { sure: same.map(of), likely: part.map(of), near: near.map(of) };
  }

  // --- The list to choose from ---

  #offer(turn: number, title: string, all: readonly Doable[]): void {
    const from = all.slice(0, SHOWN);
    this.#list = { turn, from };
    this.#deps.spoken.offer(from.length);
    const more = all.length > SHOWN ? ` The first ${SHOWN} of ${all.length} are here: say more of the name for another.` : '';
    this.#turns.change(turn, {
      state: 'asks', outcome: `Say its number, or click it.${more}`,
      card: { title, isChoice: true, rows: from.map(({ action, where }) => ({ text: action, ...(where && { detail: where }) })) },
    });
  }

  async #pick(turn: number, place: number): Promise<void> {
    const chosen = this.#list?.from[place - 1];
    if (!chosen) return;
    this.#closeList(`Chosen: ${chosen.action}`);
    await this.#do(turn, chosen);
  }

  /** The list is no longer there to choose from. */
  #closeList(outcome = 'Nothing was chosen.'): void {
    if (this.#list) this.#turns.change(this.#list.turn, { state: 'done', card: null, outcome });
    this.#list = null;
  }

  // --- Doing it ---

  async #do(turn: number, doable: Doable): Promise<void> {
    this.#turns.change(turn, { action: doable.action, outcome: '', state: 'working', card: null });
    this.#turns.change(turn, 'opens' in doable ? await this.#open(doable.opens) : await this.#start(turn, doable.starts));
  }

  async #open(command: AppCommand): Promise<Change> {
    const answer = await this.#deps.commands.run(command);
    if (answer.outcome === 'done') return { state: 'done', outcome: 'Done.' };
    return { state: 'failed', outcome: answer.outcome === 'refused' ? answer.why : 'It could not be shown now: there is nothing here to do it on, or something is open that waits for you.' };
  }

  /** As many as the user asks for: only a model has a limit. One that makes a worktree is asked about, as it changes the repository. */
  async #start(turn: number, asked: Start): Promise<Change> {
    const { start, makesWorktree, ...question } = this.#deps.sessions.empty(asked);
    if (makesWorktree) {
      const refused = await this.#refusedBy(turn, question);
      if (refused) return { state: 'failed', outcome: refused };
    }
    const { sessionId } = await start();
    const isShown = await this.#show(sessionId);
    return { state: 'done', outcome: isShown ? 'The session is open.' : 'The session was started. It is in the list of sessions.' };
  }

  /** A window with many projects may need longer than one wait to read its lists again: the second time it has them. */
  async #show(sessionId: string): Promise<boolean> {
    const command: AppCommand = { kind: 'session', sessionId };
    const first = await this.#open(command);
    return (first.state === 'done' ? first : await this.#open(command)).state === 'done';
  }

  /** Why it is not to be done, or null after a yes. */
  async #refusedBy(turn: number, question: Omit<ReturnType<VoiceSessions['empty']>, 'start' | 'makesWorktree'>): Promise<string | null> {
    const tool = 'start_empty_session_in_worktree';
    const asked = this.#deps.confirmations().request({ sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME, tool, ...question, answers: answersFor(tool, false) }, { timeoutMs: ANSWER_MS });
    if (!asked) return 'Another question of the voice waits for you: answer that one first.';
    this.#turns.change(turn, { state: 'asks', outcome: 'It makes a new worktree: say yes, or click Allow.' });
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

function whyUnknown(readings: readonly Reading[]): string {
  if (readings.some(reading => (reading.do === 'start' || reading.do === 'tab') && !reading.project)) return 'There is no project to do it in.';
  // The name that was said, where the words say that it is one.
  const said = readings.map(reading => (reading.do === 'go' ? reading.name : reading.project)).find(name => name && !name.isExact);
  return said ? `Nothing was found by the name "${String(said.names.at(-1))}".` : 'That is no command I know.';
}
