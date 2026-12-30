// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last messages of a conversation, read out of the viewer entries of its transcript (session-control.ts).

import { turnOf, COMMAND_TEXT } from './prompt-improver';
import type { Message } from './session-control-read';

/** A viewer entry of a transcript (transcript-reader.js), as far as it is read here. */
interface Entry {
  type?: string;
  uuid?: unknown;
  origin?: { kind?: string };
  rowSource?: string;
  isCompactSummary?: boolean;
  isAuthorKnown?: boolean;
  isSidechain?: boolean | undefined;
  isMeta?: boolean;
  timestamp?: string | number;
  message?: { id?: string; role?: string; content?: unknown };
  attachment?: { type?: string; origin?: { kind?: string }; prompt?: unknown; source_uuid?: unknown };
}

interface MessageIndex {
  ids: Set<string>;
  texts: Set<string>;
  textsWithoutId: Set<string>;
}

// Both CLIs now say who wrote each record. These texts are only for older
// records, which do not: Claude's shell commands and background task notices,
// besides COMMAND_TEXT, and Codex's AGENTS.md.
const WRITTEN_BY_CLAUDE = /^<(bash-input|bash-stdout|bash-stderr|local-command-caveat|task-notification)>/;
const AGENTS_FILE = /^# AGENTS\.md instructions[\s\S]*<INSTRUCTIONS>/;
const REMINDER_START = '<system-reminder>';
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;

/** Is what an older record says the CLI's own text? Only Claude writes reminders, and only Codex writes AGENTS.md. */
function isCliText({ role, text }: Message, cli: string): boolean {
  if (cli === 'codex' && text.startsWith(REMINDER_START)) return false;
  if (COMMAND_TEXT.test(text)) return true;
  return role === 'user' && (WRITTEN_BY_CLAUDE.test(text) || (cli === 'codex' && AGENTS_FILE.test(text)));
}

/** A user's entry without Claude's reminders to the model, which may come with the user's own text. */
function withoutReminders(entry: Entry | null | undefined): Entry | null | undefined {
  const content = entry?.message?.content;
  if (entry?.type !== 'user' || !content) return entry;
  const clean = (value: unknown): unknown => (typeof value === 'string' ? value.replace(REMINDER, '') : value);
  const cleaned = Array.isArray(content) ? (content as ({ type?: string; text?: unknown } | null)[]).map((block) => (block?.type === 'text' ? { ...block, text: clean(block.text) } : block)) : clean(content);
  return { ...entry, message: { ...entry.message, content: cleaned } };
}

// A command that starts a turn, as Claude records it: its name, then nothing or its arguments, which may have any tags
// in them.
const TYPED_COMMAND = /^<command-message>[^<]*<\/command-message>\s*<command-name>\/?([^<\s/][^<\s]*)<\/command-name>/;
const ARGS_OPEN = '<command-args>';
const ARGS_CLOSE = '</command-args>';

/** What follows a command's name: '' when nothing does, its arguments in their element, null when it is something else. */
function argsOf(rest: string): string | null {
  if (!rest) return '';
  const element = rest.trimStart();
  const isArgs = element.startsWith(ARGS_OPEN) && element.endsWith(ARGS_CLOSE);
  return isArgs ? element.slice(ARGS_OPEN.length, -ARGS_CLOSE.length) : null;
}

/** A person's text as it was typed: a command is `/name args`. */
function typedText(text: string): string {
  const [head, name] = TYPED_COMMAND.exec(text) ?? [];
  const args = head === undefined ? null : argsOf(text.slice(head.length));
  return name && args !== null ? `/${name} ${args}`.trim() : text;
}

/** Whether a row is a local command's, which the CLI writes. */
const isLocal = (entry: Entry | null | undefined): boolean => entry?.type === 'user' && entry.rowSource === 'local';

/** What a person wrote, as it was typed; a local command is the CLI's own. */
function humanTurn(entry: Entry, turn: Message): Message | null {
  return isLocal(entry) && isCliText(turn, 'claude') ? null : { ...turn, text: typedText(turn.text) };
}

/** Whether nobody typed a turn: a local command, a summary of /compact, a background task's notice or a text of Claude's. */
function isByClaude(entry: Entry | null | undefined, turn: Message): boolean {
  if (isLocal(entry) || entry?.isCompactSummary) return true;
  if (turn.role === 'user' && entry?.origin?.kind === 'task-notification') return true;
  return isCliText(turn, 'claude');
}

/**
 * What an entry of Claude's says. What a person wrote is always shown, except
 * for a local command, and in a side chain, which is another conversation.
 */
function claudeTurn(entry: Entry | null | undefined): Message | null {
  const isHuman = entry?.type === 'user' && entry.origin?.kind === 'human';
  const turn = turnOf(isHuman ? { ...entry, isMeta: false } : withoutReminders(entry));
  if (!turn) return null;
  if (isHuman) return humanTurn(entry, turn);
  return isByClaude(entry, turn) ? null : turn;
}

/** What an entry of Codex's or OpenCode's says. The harness has already left out what Codex says is its own. */
function plainTurn(entry: Entry | null | undefined, cli: string): Message | null {
  const turn = entry?.isCompactSummary ? null : turnOf(entry);
  return turn && cli === 'codex' && !entry?.isAuthorKnown && isCliText(turn, cli) ? null : turn;
}

/**
 * A message typed while Claude worked, as an ordinary entry, or null for any
 * other attachment, such as a background notice. Claude keeps it only there,
 * right before the answer that has read it.
 */
function queuedEntry({ attachment, isSidechain }: Entry): Entry | null {
  if (attachment?.type !== 'queued_command' || attachment.origin?.kind !== 'human') return null;
  const { prompt, origin, source_uuid: uuid } = attachment;
  return { type: 'user', uuid, origin, isSidechain, message: { role: 'user', content: prompt } };
}

// UUIDs match across turns. Text matches only within a turn when either
// record lacks a UUID. Track only messages actually shown, as before.
function messageIndex(): MessageIndex {
  return { ids: new Set<string>(), texts: new Set<string>(), textsWithoutId: new Set<string>() };
}

function rememberUser(own: MessageIndex, other: MessageIndex, id: string, text: string): boolean {
  if (id ? other.ids.has(id) || other.textsWithoutId.has(text) : other.texts.has(text)) return false;
  if (id) own.ids.add(id);
  else own.textsWithoutId.add(text);
  own.texts.add(text);
  return true;
}

/** One entry read as what it says: of Claude's, a message typed while it worked is an entry too. */
function readTurn(entry: Entry | null | undefined, cli: string): { read: Entry | null | undefined; turn: Message | null; isQueued: boolean } {
  const isQueued = cli === 'claude' && entry?.type === 'attachment';
  const read = isQueued ? queuedEntry(entry) : entry;
  const turn = cli === 'claude' ? claudeTurn(read) : plainTurn(read, cli);
  return { read, turn, isQueued };
}

/** The user's messages of Claude's shown so far, by where they were recorded. */
interface Recorded {
  ordinary: MessageIndex;
  queued: MessageIndex;
}

/** Whether a user's message of Claude's is not the other record of one already shown; it is remembered. */
function isNewUser({ ordinary, queued }: Recorded, read: Entry | null | undefined, text: string, isQueued: boolean): boolean {
  const id = typeof read?.uuid === 'string' ? read.uuid : '';
  return rememberUser(isQueued ? queued : ordinary, isQueued ? ordinary : queued, id, text);
}

/** An answer ends the turn a text is matched in: only the ids stay. */
function forgetTexts({ ordinary, queued }: Recorded): void {
  for (const index of [ordinary, queued]) {
    index.texts.clear();
    index.textsWithoutId.clear();
  }
}

type Keyed = Message & { key?: string | number };

/** Adds an answer, to the message before when both are entries of one. */
function addAnswer(messages: Keyed[], turn: Message, read: Entry | null | undefined): void {
  const key = read?.message?.id || read?.timestamp;
  const previous = messages.at(-1);
  if (key && previous?.key === key) previous.text += `\n\n${turn.text}`;
  else messages.push(key ? { ...turn, key } : turn);
}

/**
 * The last `n` messages, as { role, text }, of the viewer entries
 * (transcript-reader.js) of a `cli`'s conversation: text only, without what the
 * CLI adds for the model. An error that ended a turn is kept, because it says
 * why the session stopped.
 *
 * Each entry is read alone (turnOf): turnsFromEntries joins everything one side
 * says into a turn, which for an agent working alone is the whole conversation.
 * One answer can be several entries: Claude's have the same message id, and
 * OpenCode's the same time. A user's message is always one entry, and so is
 * each of Codex's answers, which have ids of their own.
 */
function lastMessages(entries: (Entry | null | undefined)[] | null | undefined, n: number, cli: string): Message[] {
  const messages: Keyed[] = [];
  const recorded: Recorded = { ordinary: messageIndex(), queued: messageIndex() };
  for (const entry of entries || []) {
    const { read, turn, isQueued } = readTurn(entry, cli);
    if (!turn) continue;
    if (turn.role !== 'user') {
      if (cli === 'claude') forgetTexts(recorded);
      addAnswer(messages, turn, read);
    } else if (cli !== 'claude' || isNewUser(recorded, read, turn.text, isQueued)) messages.push(turn);
  }
  return n > 0 ? messages.slice(-n).map(({ role, text }) => ({ role, text })) : [];
}

export { lastMessages };
