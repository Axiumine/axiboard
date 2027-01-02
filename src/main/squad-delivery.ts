// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line that wakes a session of a squad when a message is sent to it
// (design 8): "axiboard: message 0007 from reviewer. Run the read_messages
// tool." Only the number and the sender: the message stays in its file
// (squad-store.js), and the session reads it with read_messages.
//
// Claude and Codex get the line in their terminal, as typed: only while the
// session is open, idle, waits for no one and has no draft of the user's
// (text typed since the last Enter, Ctrl-C or Ctrl-U), and 1500 ms after it
// became idle, since Claude may say that it waits for the user just after its
// title says idle. Enter follows 80 ms later, as the app sends a line. If the
// session has not gone to work 8000 ms later, the line is typed once more;
// then not again until the session is next idle.
//
// OpenCode never gets anything in its terminal, not even when its service
// fails: there the line could join a draft, answer a permission request or a
// question. It is sent through the service, to an open session that is idle
// for its terminal and for the service (confirmIdle), whatever the user is
// typing, which the service does not touch. Each wake has its own message id:
// OpenCode keeps one message per id, so after an answer that did not come the
// message is looked for (findPrompt), and sent again with the same id only
// when it is missing. One that was not sent waits for the next idle.
//
// A session has one wake at most: a newer one takes its place, since
// read_messages reads every message the session has not read. A line that is
// not about a message (`keep`: Send back, Continue) is nowhere else to be read,
// so it stays in the wake and what comes after joins it.

export const IDLE_DELAY_MS = 1500;
export const ENTER_AFTER_MS = 80;
export const CHECK_AFTER_MS = 8000;
const TERMINAL_TRIES = 2;

type Timer = ReturnType<typeof setTimeout>;

/** The line for message `number` of a squad. */
export const wakeLine = (number: number, from: string): string => `axiboard: message ${String(number).padStart(4, '0')} from ${from}. Run the read_messages tool.`;

/** What a session is, as stateOf tells: only these fields are read. */
export interface SquadDeliveryState {
  live?: boolean;
  busy?: boolean;
  attention?: boolean;
  exited?: boolean;
  /** 'terminal' when the line is typed there, 'api' when OpenCode's service takes it. */
  channel?: string;
}

export interface SquadDeliveryOptions {
  stateOf: (id: string) => SquadDeliveryState | null | undefined;
  write: (id: string, data: string) => void;
  confirmIdle: (id: string) => Promise<boolean>;
  /** Resolves 'sent', 'failed' or 'unknown'. */
  sendPrompt: (id: string, line: string, messageId: string | null) => Promise<string>;
  /** Resolves 'found', 'missing' or 'unknown'. */
  findPrompt: (id: string, messageId: string | null) => Promise<string>;
  newMessageId: () => string;
  /** The user sent something to the session. */
  onSent?: ((id: string) => void) | undefined;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer | null) => void;
}

export interface SquadDelivery {
  enqueue(sessionId: string, line: string, options?: { keep?: boolean }): void;
  onStateChange(sessionId: string): void;
  onUserInput(sessionId: string, data: unknown): void;
  rekey(from: string, to: string): void;
  /** Whether the user has typed something there that is not sent. */
  hasDraft(sessionId: string): boolean;
}

interface Wake {
  id: string;
  line: string;
  /** The lines of the wake that nothing else would say again. */
  kept: readonly string[];
  wasReady: boolean;
  tries: number;
  timer: Timer | null;
  check: Timer | null;
  isSending: boolean;
  messageId: string | null;
  isLost: boolean;
}

// What keys send that is not text: arrows, a window's focus reports, the marks around a paste.
// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- the escape character is what starts such a sequence
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|O.|[^[O])/g;
const CLOSES_DRAFT = new Set(['\r', '\x03', '\x15']);

/** What was written, but for what keys send that is not text. */
export const typedText = (data: string): string => data.replace(ESCAPES, '');

/** Is a draft open after the user typed `data`? */
function draftAfter(isOpen: boolean, data: unknown): boolean {
  let open = isOpen;
  for (const char of typedText(String(data))) {
    if (CLOSES_DRAFT.has(char)) open = false;
    else if (char >= ' ' && char !== '\x7f') open = true;
  }
  return open;
}

const isReady = (state: SquadDeliveryState | null | undefined): boolean => !!state?.live && !state.exited && !state.busy && !state.attention;

type SetTimer = (callback: () => void, ms: number) => Timer;
type ClearTimer = (timer: Timer | null) => void;

/** The wakes that wait, one a session at most. */
function createQueue(clearTimer: ClearTimer) {
  const waiting = new Map<string, Wake>(); // session id → its wake

  const isCurrent = (wake: Wake): boolean => waiting.get(wake.id) === wake;

  function drop(id: string): void {
    const wake = waiting.get(id);
    if (!wake) return;
    clearTimer(wake.timer);
    clearTimer(wake.check);
    waiting.delete(id);
  }

  /** The session has another id now. */
  function move(from: string, to: string): void {
    const wake = waiting.get(from);
    if (!wake) return;
    waiting.delete(from);
    drop(to);
    wake.id = to;
    waiting.set(to, wake);
  }

  return { waiting, isCurrent, drop, move };
}

type Queue = ReturnType<typeof createQueue>;

// --- OpenCode: its service ---

function createServiceSender({ stateOf, confirmIdle, sendPrompt, findPrompt, newMessageId }: SquadDeliveryOptions, { isCurrent, drop }: Queue) {
  /** Whether OpenCode has the message now. */
  async function sendThrough(wake: Wake): Promise<boolean> {
    // Checking and sending are two steps: what the terminal says is read again in between.
    if (!(await confirmIdle(wake.id)) || !isCurrent(wake) || !isReady(stateOf(wake.id))) return false;
    if (wake.isLost) {
      const found = await findPrompt(wake.id, wake.messageId);
      if (found !== 'missing') return found === 'found';
    } else {
      wake.messageId = newMessageId();
    }
    let result = await sendPrompt(wake.id, wake.line, wake.messageId);
    if (result === 'unknown') {
      const found = await findPrompt(wake.id, wake.messageId);
      if (found === 'found') return true;
      if (found === 'missing') result = await sendPrompt(wake.id, wake.line, wake.messageId);
    }
    wake.isLost = result === 'unknown';
    return result === 'sent';
  }

  return async function send(wake: Wake): Promise<void> {
    wake.isSending = true;
    let isSent = false;
    try {
      isSent = await sendThrough(wake);
    } catch {
      // Not sent, as far as anyone knows: it waits for the next idle.
    }
    wake.isSending = false;
    if (isSent && isCurrent(wake)) drop(wake.id);
  };
}

/** What gives the wakes to their sessions; `drafts`: the sessions with text typed and not sent. */
interface Giving {
  queue: Queue;
  drafts: Set<string>;
  setTimer: SetTimer;
  clearTimer: ClearTimer;
}

/** Returns `later(wake)`: the wake is given in 1500 ms, if the session is still ready then. */
function createGiver(options: SquadDeliveryOptions, { queue, drafts, setTimer, clearTimer }: Giving) {
  const { stateOf, write } = options;
  const send = createServiceSender(options, queue);

  function give(wake: Wake): void {
    if (!queue.isCurrent(wake) || wake.isSending || wake.check) return;
    const state = stateOf(wake.id);
    if (!state?.live) {
      queue.drop(wake.id);
      return;
    }
    if (!isReady(state)) return;
    if (state.channel === 'api') void send(wake);
    else if (!drafts.has(wake.id)) type(wake);
  }

  // --- Claude and Codex: the terminal ---

  function type(wake: Wake): void {
    wake.tries += 1;
    write(wake.id, wake.line);
    setTimer(() => {
      write(wake.id, '\r');
    }, ENTER_AFTER_MS);
    wake.check = setTimer(() => {
      wake.check = null;
      if (wake.tries < TERMINAL_TRIES) give(wake);
    }, CHECK_AFTER_MS);
  }

  return function later(wake: Wake): void {
    clearTimer(wake.timer);
    wake.timer = setTimer(() => {
      wake.timer = null;
      give(wake);
    }, IDLE_DELAY_MS);
  };
}

// --- What happens to the session ---

function createSessionEvents({ stateOf, onSent }: SquadDeliveryOptions, { queue, drafts, clearTimer }: Giving, later: (wake: Wake) => void) {
  const { waiting, drop } = queue;

  function onStateChange(sessionId: string): void {
    const state = stateOf(sessionId);
    if (!state?.live) {
      drop(sessionId);
      drafts.delete(sessionId);
      return;
    }
    const wake = waiting.get(sessionId);
    if (!wake) return;
    // At work after its line was typed: the line was taken.
    if (state.busy && wake.check) {
      drop(sessionId);
      return;
    }
    const ready = isReady(state);
    if (ready === wake.wasReady) return;
    wake.wasReady = ready;
    if (!ready) {
      clearTimer(wake.timer);
      wake.timer = null;
      return;
    }
    wake.tries = 0;
    later(wake);
  }

  function onUserInput(sessionId: string, data: unknown): void {
    if (String(data).includes('\r')) onSent?.(sessionId);
    const wasOpen = drafts.has(sessionId);
    const isOpen = draftAfter(wasOpen, data);
    if (isOpen === wasOpen) return;
    if (isOpen) drafts.add(sessionId);
    else drafts.delete(sessionId);
    const wake = waiting.get(sessionId);
    if (!isOpen && wake?.wasReady) later(wake);
  }

  function rekey(from: string, to: string): void {
    if (!from || !to || from === to) return;
    queue.move(from, to);
    if (drafts.delete(from)) drafts.add(to);
  }

  return { onStateChange, onUserInput, rekey };
}

/** The line of a new wake: what the old one must still say, then what is said now. */
function joined(before: readonly string[] = [], said: string, keep: boolean): { line: string; kept: readonly string[] } {
  if (!keep) return { line: [...before, said].join(' '), kept: before };
  const kept = before.includes(said) ? before : [...before, said];
  return { line: kept.join(' '), kept };
}

/**
 *   stateOf(id)        a session by its current id: { live, busy, attention, exited,
 *                      channel: 'terminal' | 'api' }, or null
 *   write(id, data)    types into its terminal
 *   confirmIdle(id)    resolves true when OpenCode's service says it is idle
 *   sendPrompt(id, line, messageId)  resolves 'sent', 'failed' or 'unknown'
 *   findPrompt(id, messageId)        resolves 'found', 'missing' or 'unknown'
 *   newMessageId()     a new id for a message in OpenCode
 *   onSent(id)         the user sent something to the session, from the window, a phone or the voice
 *   setTimer, clearTimer  setTimeout and clearTimeout, unless a test says otherwise
 * Returns:
 *   enqueue(id, line)        the wake of a message
 *   onStateChange(id)        on every event that may change a session's state
 *   onUserInput(id, data)    what the user typed into the session, from the window or a phone
 *   rekey(from, to)          the session has another id now
 */
export function createSquadDelivery(options: SquadDeliveryOptions): SquadDelivery {
  const {
    stateOf,
    setTimer = setTimeout,
    clearTimer = (timer: Timer | null) => {
      clearTimeout(timer ?? undefined);
    },
  } = options;
  const queue = createQueue(clearTimer);
  const drafts = new Set<string>(); // sessions with text typed and not sent
  const giving: Giving = { queue, drafts, setTimer, clearTimer };
  const later = createGiver(options, giving);

  function enqueue(sessionId: string, said: string, { keep = false }: { keep?: boolean } = {}): void {
    const { line, kept } = joined(queue.waiting.get(sessionId)?.kept, said, keep);
    queue.drop(sessionId);
    const state = stateOf(sessionId);
    if (!state?.live) return;
    const wake: Wake = {
      id: sessionId,
      line,
      kept,
      wasReady: isReady(state),
      tries: 0,
      timer: null,
      check: null,
      isSending: false,
      messageId: null,
      isLost: false,
    };
    queue.waiting.set(sessionId, wake);
    if (wake.wasReady) later(wake);
  }

  return { enqueue, ...createSessionEvents(options, giving, later), hasDraft: (id) => drafts.has(id) };
}
