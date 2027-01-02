// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one way the interface types into a session. A session that waits for an answer to a permission or a question takes
// what is typed as the answer, and Enter on a permission is a yes: nothing types into one. Every part of the interface
// that writes in a session's terminal by itself uses this, never 'terminal-input' of its own. The keys the user presses
// in a terminal on screen are theirs, and go as they are, but through keyDoor: what was typed for another part of the
// interface, just before a key brought the keyboard there, never answers what the session asks.
//
//   await insertText(typist, { current: sessionId, cli: 'Codex' }, text);          puts it at the prompt
//   await sendInto(typist, { current: sessionId }, messageLine(text, paths));      puts it there and presses Enter
//   await typeInto(typist, into, (write) => write('\u001b'));                      any other keys
//
// Each answers whether it was typed: the caller keeps the text until it was. What holds it is said here. A session whose
// mark alone says that it waits (the mark can outlive the question) is typed into after the user's yes, with the focus
// on No; one with a question or a permission open for sure is not, and neither is one that does not run: the computer
// would drop what is typed without a word.
import { paste } from '@axiboard/shared/chat/answer-keys';
import { pasteText, terminalSend } from '@axiboard/shared/attachment-paste';
import { groupTools } from '@axiboard/shared/chat/chat-groups';
import { Transcript } from '@axiboard/shared/chat/transcript';
import { isList } from '@axiboard/shared/is-record';
import { liveFromStates } from '@axiboard/shared/session-rows';
import type { Link } from '../link/link';
import { attempt } from './attempt';
import type { Dialogs } from './contract';
import type { Typed } from './prepared';

export interface Typist {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

export interface Into {
  /** The id the session has when it is typed into: it may get another one while the text is written. */
  readonly current: string;
  /** The name of its CLI, as what is said names it. */
  readonly cli?: string | undefined;
}

/** What is typed, and how long after it Enter follows. */
export interface Line {
  readonly writes: readonly string[];
  readonly enterAfterMs: number;
  /** Asked once the session may be typed into, before the first write; false types nothing. */
  readonly before?: (() => Promise<boolean>) | undefined;
}

/** 'gone': the session does not run. 'asking': a question or a permission is open for sure. 'marked': only its mark says so. */
type Waits = 'gone' | 'asking' | 'marked' | null;

/** 'held': nothing is typed. 'overruled': the user said to type although the session is marked as waiting. */
type Leave = 'free' | 'overruled' | 'held';

/** A key this soon after the keyboard came was typed before what is on screen could be seen. */
const BREATH_MS = 1000;

/** How often a door that is closed looks whether its session still waits. */
export const DOOR_LOOK_MS = 500;

const KEPT = 'Keys typed just after the change were not sent.';
export const SHUT_WORDS = 'This session waits for an answer: what you type is not sent. Press an arrow key or click here to answer.';

/** As many entries as are enough to find what the CLI's prompt shows. */
const TAIL = 500;

/** The desktop's words for a message a prompt of the terminal holds back. */
export const heldText = (cli: string): string => `Not sent: ${cli} is asking something in the terminal. Answer it there first.`;

const staleText = (cli: string): string => `This session is still marked as waiting for your answer. Look at its terminal first: what is typed into a question of ${cli} answers it, and Enter on a permission is a yes. Type only if nothing is asked there.`;

export const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The id of the question or plan that the CLI's prompt shows now, as the conversation has it; null for none. */
export async function shownPrompt(link: Link, sessionId: string): Promise<string | null> {
  const result = link.has('read-session-tail') ? await link.request('read-session-tail', sessionId, TAIL) : await link.request('read-session-entries', sessionId, 0);
  const entries: unknown[] = result.entries ?? [];
  const row = groupTools(new Transcript({ thinking: true }).add(entries)).find((one) => one.kind === 'item' && one.next);
  return row?.kind === 'item' ? row.item.id : null;
}

/** Whether Claude Code asks a permission for certain, read as the window reads it. */
export async function askedPermission(link: Link, sessionId: string): Promise<boolean> {
  return !!(await link.computer('get-asked-permission', sessionId));
}

/** Read at this moment. What cannot be read of the question leaves the mark to hold. */
async function waitsNow(link: Link, sessionId: string): Promise<Waits> {
  const states = await link.request('get-session-states');
  const state = liveFromStates(isList(states) ? states : [])[sessionId];
  if (!state || state.exited) return 'gone';
  if (!state.attention) return null;
  const confirmations = link.has('get-confirmations') ? await link.request('get-confirmations') : [];
  const open = await Promise.all([askedPermission(link, sessionId), shownPrompt(link, sessionId)]).then(
    ([asked, prompt]) => asked || prompt !== null,
    () => false,
  );
  if (open) return 'asking';
  // Axiboard's own question marks a session too, and nothing typed answers it.
  return confirmations.some((one) => one.sessionId === sessionId) ? null : 'marked';
}

async function mayType({ link, dialogs }: Typist, into: Into): Promise<Leave> {
  const { cli = 'the CLI' } = into;
  const held = (why: 'gone' | 'asking'): Leave => {
    dialogs.notice(why === 'gone' ? 'Not sent: the session is not running.' : heldText(cli), 'error');
    return 'held';
  };
  const waits = await waitsNow(link, into.current);
  if (waits === null) return 'free';
  if (waits !== 'marked') return held(waits);
  if (!(await dialogs.confirm({ title: 'Is it still asking?', text: staleText(cli), yes: 'Type anyway', danger: true, allows: true }))) return 'held';
  // A question may have opened, or the session ended, while this one was read.
  const now = await waitsNow(link, into.current);
  return now === 'gone' || now === 'asking' ? held(now) : 'overruled';
}

type Write = (data: string) => Promise<unknown>;

/** Runs `writes` when the session may be typed into; what the computer refuses is said. True when all was typed. */
export async function typeInto(typist: Typist, into: Into, writes: (write: Write, leave: Leave) => Promise<unknown>): Promise<boolean> {
  let typed = false;
  await attempt(typist.dialogs, async () => {
    const leave = await mayType(typist, into);
    if (leave === 'held') return;
    await writes((data) => typist.link.request('terminal-input', into.current, data), leave);
    typed = true;
  });
  return typed;
}

/** Puts a text at the prompt as one paste, without Enter. */
export const insertText = (typist: Typist, into: Into, text: string): Promise<boolean> => typeInto(typist, into, (write) => write(paste(text)));

/** A message: pasted, so that its new lines send nothing, then the paths of the files that go with it. */
export function messageLine(text: string, paths: readonly string[] = []): Line {
  // Control characters but tabs and new lines would end the paste.
  const written = text.replace(/\p{Cc}/gu, (control) => (control === '\t' || control === '\n' ? control : ''));
  const said = written && paths.length ? `${written.trimEnd()} ` : written;
  const writes = [...(said ? [`\u001b[200~${said}\u001b[201~`] : []), ...(paths.length ? [pasteText([...paths])] : [])];
  return { writes, enterAfterMs: paths.length ? 300 : 80 };
}

/** A command as it is typed and run. */
export const typedLine = (text: string): Line => terminalSend(text.trimEnd(), []);

/** Why a session takes nothing more, read now; null while it may be typed into. */
async function stopped(link: Link, into: Into, leave: Leave): Promise<'gone' | 'asking' | null> {
  const waits = await waitsNow(link, into.current);
  if (waits === 'gone') return 'gone';
  return waits === 'asking' || (waits === 'marked' && leave === 'free') ? 'asking' : null;
}

/** What a line has done before it is written; false types nothing, and a session that waits by then is an error. */
async function readied(link: Link, into: Into, { before }: Line, leave: Leave): Promise<boolean> {
  if (!before) return true;
  if (!(await before())) return false;
  // The computer, or the user, was asked: the session may wait by now.
  const now = await stopped(link, into, leave);
  if (now) throw new Error(now === 'gone' ? 'Not sent: the session is not running.' : heldText(into.cli ?? 'the CLI'));
  return true;
}

/** Types a line and presses Enter, unless the session ended or began to ask something meanwhile. */
export async function sendInto(typist: Typist, into: Into, line: Line, wait: (ms: number) => Promise<unknown> = pause): Promise<boolean> {
  let ready = true;
  const typed = await typeInto(typist, into, async (write, leave) => {
    ready = await readied(typist.link, into, line, leave);
    if (!ready) return;
    for (const data of line.writes) await write(data);
    await wait(line.enterAfterMs);
    const now = await stopped(typist.link, into, leave);
    if (now) throw new Error(now === 'gone' ? 'Typed, not sent: the session ended.' : 'Typed, not sent: the session began to ask something. Answer it in the terminal first.');
    await write('\r');
  });
  return typed && ready;
}

/** What is read of the key just pressed. */
type Heard = Pick<Typed, 'presses' | 'key' | 'text' | 'repeats' | 'clicked' | 'prefixed' | 'wrote'>;

/** The keys of the user in one session's terminal on screen. */
interface KeyDoor {
  /** The terminal has just been given the keyboard. */
  readonly came: () => void;
  /** A key or a paste for the session: `write` sends it, now, later or never. */
  readonly type: (write: () => void) => void;
  /** A click or the wheel in the terminal. */
  readonly acted: () => void;
  /** Looks whether a session whose door is closed still waits. */
  readonly recheck: () => void;
}

/** Whether the CLI may be asking, read now: Axiboard's own question takes nothing typed. What cannot be read counts. */
const isWaiting = (link: Link, sessionId: string): Promise<boolean> =>
  waitsNow(link, sessionId).then(
    (waits) => waits === 'asking' || waits === 'marked',
    () => true,
  );

/**
 * 'asking': whether the session waits is being read, and what is typed meanwhile is held. 'closed': it waits, and
 * nothing was written since the keyboard came. 'shut': something was, or a key that writes brought the keyboard, and
 * only an act that no sentence holds opens.
 */
type Door = 'open' | 'asking' | 'closed' | 'shut';

/** A key at a door that is not open, as it was when it came. */
interface Pressed {
  readonly write: () => void;
  readonly key: string;
  readonly text: boolean;
  /** It is an Enter on the heels of another: a key that is held. */
  readonly repeats: boolean;
  /** It came in the breath after the keyboard. */
  readonly early: boolean;
}

/**
 * What a door does with a key: sends it and opens, sends it as it is, drops it, drops it and shuts for good, or drops it
 * and opens.
 */
type Does = 'open' | 'pass' | 'drop' | 'shut' | 'unlock';

/** What moves in a CLI's prompt. */
const ARROW = /(^|\+)(up|down|left|right)$/;
const DIGIT = /^(shift\+)?\d$/;
const ENTER: ReadonlySet<string> = new Set(['return', 'kpenter']);

/**
 * Whether the key is one a user who has looked answers with, and no key held down. Shift+Tab is none: on a permission of
 * Claude Code it says yes to every edit.
 */
const answers = ({ key, repeats }: Pressed): boolean => key === 'escape' || key === 'tab' || ARROW.test(key) || DIGIT.test(key) || (ENTER.has(key) && !repeats);

/**
 * A shut door. An Escape only denies. No sentence holds an arrow or tab: they open it, and are not sent, as Tab adds words
 * to an answer and Down on a permission of Claude Code goes to "Yes, and don't ask again", which an Enter would then give.
 */
function atShut(key: string): Does {
  if (key === 'escape') return 'pass';
  return key === 'tab' || ARROW.test(key) ? 'unlock' : 'drop';
}

function doesAt(shut: boolean, pressed: Pressed): Does {
  if (shut) return atShut(pressed.key);
  const { key, text, early } = pressed;
  // A digit alone answers; any other writing is a sentence that began.
  if (text && !DIGIT.test(key)) return 'shut';
  return answers(pressed) && !early ? 'open' : 'drop';
}

interface DoorState {
  door: Door;
  cameAt: number;
  /** The keys heard when the keyboard came. */
  since: number;
  /** What is held while the session is asked about. */
  held: Pressed[];
  /** Goes up each time the keyboard comes, or the mouse opens: an answer asked for earlier is for nothing. */
  round: number;
}

interface DoorParts {
  readonly now: () => number;
  /** Says whether the door is shut for good, which a line on screen tells. */
  readonly shows: (shut: boolean) => void;
}

interface Doorway extends Typist, DoorParts {
  readonly sessionId: string;
  readonly state: DoorState;
}

/**
 * The sessions whose door was shut and not opened since. The box of a terminal is made anew, and gets the keyboard back,
 * with nothing done by the user: a window too small for a moment, a dialog that closes, a view drawn again.
 */
const shutDoors = new WeakMap<Link, Set<string>>();

function shutOf(link: Link): Set<string> {
  const made = shutDoors.get(link) ?? new Set<string>();
  shutDoors.set(link, made);
  return made;
}

/** A session that takes another id keeps its door as it was. */
export function rekeyDoor(link: Link, from: string, to: string): void {
  const shut = shutOf(link);
  if (shut.delete(from)) shut.add(to);
}

function move({ state, shows, link, sessionId }: Doorway, door: Door): void {
  state.door = door;
  if (door === 'shut') shutOf(link).add(sessionId);
  if (door === 'open') shutOf(link).delete(sessionId);
  shows(door === 'shut');
}

/** One key, once it is known that the session waits. */
function knock(way: Doorway, pressed: Pressed): void {
  const { state, dialogs } = way;
  const does = state.door === 'open' ? 'pass' : doesAt(state.door === 'shut', pressed);
  if (does === 'open' || does === 'shut') move(way, does);
  if (does === 'unlock') move(way, 'open');
  else if (state.door === 'open' || does === 'pass') pressed.write();
  else if (state.door === 'closed') dialogs.notice(KEPT, 'hint');
}

/** Reads whether the session waits, and says it, unless the keyboard came again meanwhile. */
function look({ link, sessionId, state }: Doorway, then: (waits: boolean) => void): void {
  const { round } = state;
  void isWaiting(link, sessionId).then((waits) => {
    if (state.round === round) then(waits);
  });
}

/**
 * Holds what is typed until it is known whether the session waits: one that does not gets all of it. `wrote`: a key that
 * writes brought the keyboard, and the door of a session that waits is shut from the start.
 */
function ask(way: Doorway, wrote: boolean): void {
  // Remembered before it is known that it waits: the keyboard may go and come back meanwhile.
  if (wrote) shutOf(way.link).add(way.sessionId);
  move(way, 'asking');
  look(way, (waits) => {
    const holds: Door = wrote ? 'shut' : 'closed';
    move(way, waits ? holds : 'open');
    for (const pressed of way.state.held.splice(0)) knock(way, pressed);
  });
}

function openByMouse(way: Doorway): void {
  way.state.round += 1;
  way.state.held = [];
  move(way, 'open');
}

/**
 * Where the keyboard comes into a session that waits for an answer, what was typed for another part of the interface
 * must not answer it: `t` of the chat and then "ry" and Enter, which on a permission is "1. Yes", however long the pause
 * before the Enter. A key that writes and brought the keyboard, as that `t`, shuts the door from the start, also when
 * more keys came in one piece with it, and so does anything written here: then no Enter, digit or "y" passes, and only
 * an arrow or tab, neither of them sent, the mouse or coming in again opens it. Brought by a key that writes nothing, or after the prefix, the
 * door takes an Enter, an Escape, a digit, an arrow or tab after a breath, as the answer of a user who looked. A click
 * is on purpose. A door once shut stays so however the keyboard leaves and comes back: only an arrow, tab or the mouse in
 * the terminal opens it, or the session waiting no more.
 */
export function keyDoor(typist: Typist, sessionId: string, heard: Heard, parts: DoorParts): KeyDoor {
  const state: DoorState = { door: 'asking', cameAt: 0, since: heard.presses, held: [], round: 0 };
  const way: Doorway = { ...typist, ...parts, sessionId, state };
  const came = (): void => {
    state.round += 1;
    state.held = [];
    state.since = heard.presses;
    state.cameAt = parts.now();
    const wasShut = shutOf(typist.link).has(sessionId);
    if (heard.clicked && !wasShut) move(way, 'open');
    else ask(way, wasShut || ((heard.text || heard.wrote) && !heard.prefixed));
  };
  const type = (write: () => void): void => {
    if (state.door === 'open') {
      write();
      return;
    }
    // No key since the mouse was used: what the terminal makes of it, as the arrows of a wheel.
    if (heard.clicked) {
      openByMouse(way);
      write();
      return;
    }
    // No key since the keyboard came: the release of the one that brought it, at most.
    if (heard.presses === state.since) return;
    const { key, text, repeats } = heard;
    const pressed: Pressed = { write, key, text, repeats, early: parts.now() - state.cameAt < BREATH_MS };
    if (state.door !== 'asking') {
      knock(way, pressed);
      return;
    }
    // What would shut it is remembered now: a held key is lost when the keyboard comes again.
    if (doesAt(false, pressed) === 'shut') shutOf(typist.link).add(sessionId);
    state.held.push(pressed);
  };
  const acted = (): void => {
    if (state.door !== 'open') openByMouse(way);
  };
  const recheck = (): void => {
    if (state.door === 'open' || state.door === 'asking') return;
    look(way, (waits) => {
      if (!waits) move(way, 'open');
    });
  };
  return { came, type, acted, recheck };
}
