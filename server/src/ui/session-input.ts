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
}

/** 'gone': the session does not run. 'asking': a question or a permission is open for sure. 'marked': only its mark says so. */
type Waits = 'gone' | 'asking' | 'marked' | null;

/** 'held': nothing is typed. 'overruled': the user said to type although the session is marked as waiting. */
type Leave = 'free' | 'overruled' | 'held';

/** A key this soon after the one before it was typed in the same breath, before what is on screen now could be seen. */
const BREATH_MS = 1000;

const KEPT = 'Keys typed just after the change were not sent.';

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

/** Types a line and presses Enter, unless the session ended or began to ask something meanwhile. */
export async function sendInto(typist: Typist, into: Into, line: Line, wait: (ms: number) => Promise<unknown> = pause): Promise<boolean> {
  return typeInto(typist, into, async (write, leave) => {
    for (const data of line.writes) await write(data);
    await wait(line.enterAfterMs);
    const waits = await waitsNow(typist.link, into.current);
    if (waits === 'gone') throw new Error('Typed, not sent: the session ended.');
    if (waits === 'asking' || (waits === 'marked' && leave === 'free')) throw new Error('Typed, not sent: the session began to ask something. Answer it in the terminal first.');
    await write('\r');
  });
}

/** What of the keys is read to tell a breath. */
type Heard = Pick<Typed, 'presses' | 'at' | 'gap'>;

/** The keys of the user in one session's terminal on screen. */
interface KeyDoor {
  /** The terminal has just been given the keyboard. */
  readonly came: () => void;
  /** A key or a paste for the session: `write` sends it, now, later or never. */
  readonly type: (write: () => void) => void;
}

/** Whether the session is marked as waiting, read now; what cannot be read counts as waiting. */
const isWaiting = (link: Link, sessionId: string): Promise<boolean> =>
  link.request('get-session-states').then(
    (states) => {
      const state = liveFromStates(isList(states) ? states : [])[sessionId];
      return !!state?.attention && !state.exited;
    },
    () => true,
  );

/**
 * 'breath': the keyboard was brought by a key and nothing was typed here yet. 'asking': whether the session waits is being
 * read, and what is typed meanwhile is held. 'shut': it waits, and what follows in the same breath is dropped.
 */
type Door = 'open' | 'breath' | 'asking' | 'shut';

interface DoorState {
  door: Door;
  /** The keys heard when the keyboard came. */
  since: number;
  /** What is held while the session is asked about. */
  held: (() => void)[];
  /** Goes up each time the keyboard comes: an answer for an earlier one is for nothing. */
  round: number;
}

/** Holds what is typed until it is known whether the session waits: then all of it is sent, or none. */
function ask({ link, dialogs }: Typist, sessionId: string, state: DoorState): void {
  const { round } = state;
  state.door = 'asking';
  void isWaiting(link, sessionId).then((waits) => {
    if (state.round !== round) return;
    const held = state.held.splice(0);
    state.door = waits ? 'shut' : 'open';
    if (waits) dialogs.notice(KEPT, 'error');
    else for (const write of held) write();
  });
}

/**
 * Where a key brought the keyboard into a session that waits for an answer, what is typed in the same breath never reaches
 * it, as it was typed for what was on screen before: `t` of the chat and then "ry" and Enter, which on a permission is
 * "1. Yes". Every key is dropped, and said, until there has been a pause. A press of the mouse is on purpose.
 */
export function keyDoor(typist: Typist, sessionId: string, heard: Heard, now: () => number): KeyDoor {
  const state: DoorState = { door: 'breath', since: heard.presses, held: [], round: 0 };
  const came = (): void => {
    state.round += 1;
    state.held = [];
    state.since = heard.presses;
    state.door = now() - heard.at < BREATH_MS ? 'breath' : 'open';
  };
  const pass = (write: () => void): void => {
    state.door = 'open';
    write();
  };
  const typed = (write: () => void): void => {
    // The mouse was used since: what follows is meant for what is on screen.
    if (state.door === 'open' || heard.at === Number.NEGATIVE_INFINITY) pass(write);
    // No key since the keyboard came: the release of the one that brought it, at most.
    else if (heard.presses === state.since) return;
    else if (state.door === 'asking') state.held.push(write);
    else if (heard.gap >= BREATH_MS) pass(write);
    else if (state.door === 'shut') typist.dialogs.notice(KEPT, 'error');
    else {
      state.held.push(write);
      ask(typist, sessionId, state);
    }
  };
  return { came, type: typed };
}
