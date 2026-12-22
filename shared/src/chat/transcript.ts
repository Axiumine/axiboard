// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's conversation as chat items, from the transcript entries the
// desktop returns (read-session-entries: Claude's format, Codex mapped onto it
// by the desktop). Built up as new entries arrive, the way the desktop's
// message viewer (public/jsonl-viewer.js) pairs each tool call with its result.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import { isShowUiName } from './genui';
import { fieldsOf, inputObject, isList, isRecord } from './tool-details';

/** An image Claude received or produced, as a data URI an Image can show. */
export type ChatImage = { uri: string; mediaType: string };

/** An item's time, its entry's. The items read from a transcript have the key even when their entry has none. */
type Timed = Partial<{ time: string | undefined }>;

export type ChatItem = Timed & (
  | { kind: 'user'; id: string; text: string; images?: ChatImage[] }
  | { kind: 'assistant'; id: string; text: string; images?: ChatImage[] }
  | { kind: 'command'; id: string; text: string; output?: string }
  /** The summary a compaction left for the conversation to go on from: Claude Code writes it as a user message. */
  | { kind: 'compact'; id: string; text: string }
  /** A background task of the agent's that ended or has news: Claude Code writes it as a user message. `detail` is its report. */
  | { kind: 'notice'; id: string; text: string; detail?: string }
  /** Claude's thinking (only with `new Transcript({ thinking: true })`). */
  | { kind: 'thinking'; id: string; text: string }
  | {
    kind: 'tool'; id: string; name: string; summary: string;
    /** What the tool was called with (an Edit's strings, a command), for the details. */
    input?: unknown;
    result?: string; error?: boolean;
    /** How many lines the whole result has (it is cut short), for "Read 120 lines". */
    lines?: number;
    /** Screenshots and other images in the result. */
    images?: ChatImage[];
  }
);

const MAX_RESULT = 2000;
// The answers to the agent's questions repeat each question and are read back for its card: kept longer.
const MAX_ANSWERS = 20_000;
const ANSWERS = /^(?:User has answered your questions|Your questions have been answered):/;

/** Terminal colour and cursor codes, which a CLI leaves in command output. */
function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
}

/** Code as Markdown writes it, a fence that is not closed included. */
const CODE = /(`{3,})[\s\S]*?(?:\1|$)|`[^`\n]+`/g;
/** What stands for the < of code while the tags go (a noncharacter: no message has it). */
const HELD = '\uFDD0';

/** Text without the wrappers Claude Code adds for itself: tags, but not those in code, which are the message's own. */
function cleanText(text: string): string {
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(CODE, (code) => code.replaceAll('<', HELD))
    .replace(/<\/?[a-zA-Z][a-zA-Z0-9_-]*(?:\s[^>]*)?\/?>/g, '')
    .replaceAll(HELD, '<')
    .trim();
}

function blocksOf(content: unknown): unknown[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return isList(content) ? content : [];
}

/** An image block's picture, when it carries its bytes (base64); other sources have nothing to show. */
function imageOf(block: unknown): ChatImage | null {
  const { type, source } = fieldsOf(block);
  const { type: encoding, data, media_type: declared } = fieldsOf(source);
  if (type !== 'image' || encoding !== 'base64' || typeof data !== 'string' || !data) return null;
  const mediaType = typeof declared === 'string' && /^image\/[\w.+-]+$/.test(declared) ? declared : 'image/jpeg';
  return { uri: `data:${mediaType};base64,${data}`, mediaType };
}

function imagesOf(content: unknown): ChatImage[] {
  return blocksOf(content).flatMap((block) => imageOf(block) ?? []);
}

function resultText(content: unknown): { text: string; lines: number } {
  const text = typeof content === 'string'
    ? content
    : blocksOf(content).map(fieldsOf).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const clean = stripAnsi(text);
  const lines = clean.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trimEnd().split('\n').length;
  const max = ANSWERS.test(clean) ? MAX_ANSWERS : MAX_RESULT;
  return { text: clean.length > max ? `${clean.slice(0, max)}…` : clean, lines };
}

/** One line saying what a tool call does. */
function toolSummary(name: string, input: unknown): string {
  if (isShowUiName(name)) {
    const title = inputObject(input)?.title;
    return typeof title === 'string' && title.trim() ? `Interactive UI: ${title.trim()}` : 'Interactive UI';
  }
  if (!isRecord(input)) return '';
  const pick = input.command ?? input.file_path ?? input.pattern ?? input.path ?? input.url ?? input.query ?? input.description ?? input.prompt;
  const text = typeof pick === 'string'
    ? pick
    : String(Object.values(input).find((v) => typeof v === 'string') ?? '');
  const line = text.split('\n')[0];
  return line.length > 160 ? `${line.slice(0, 160)}…` : line;
}

/** A slash command as Claude Code records it: <command-name>/x</command-name><command-args>…</command-args>. */
function slashCommand(text: string): string | null {
  const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(text)?.[1]?.trim();
  if (!name) return null;
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
  return args ? `${name} ${args}` : name;
}

const TASK_NOTIFICATION = /^\s*<task-notification>/;

/**
 * What a background task's notification says, if the entry is one: its summary
 * and its report. Claude Code marks it with its origin; older transcripts have
 * only the text. What a person pasted is theirs.
 */
function taskNotice(entry: Record<string, unknown>, text: string): { text: string; detail?: string } | null {
  const origin = fieldsOf(entry.origin).kind;
  if (entry.type !== 'user' || origin === 'human' || (origin !== 'task-notification' && !TASK_NOTIFICATION.test(text))) return null;
  const summary = /<summary>([\s\S]*?)<\/summary>/.exec(text)?.[1]?.trim();
  // To the last closing tag: a report may quote the tags.
  const detail = /<result>([\s\S]*)<\/result>/.exec(text)?.[1]?.trim();
  return { text: summary || 'Background task update', ...(detail ? { detail } : {}) };
}

/** A field the items carry as text: a transcript writes it so, and anything else reads as its text. */
const textOf: (value: unknown) => string = String;

/** The time of an entry, for its items. */
const timeOf = (value: unknown): string | undefined => (value ? textOf(value) : undefined);

/** The line of a side question (/btw), which the desktop adds to a session's entries. */
function sideQuestion(entry: Record<string, unknown>): ChatItem | null {
  const question = typeof entry.question === 'string' ? entry.question.trim() : '';
  if (!question || typeof entry.uuid !== 'string') return null;
  const answer = typeof entry.answer === 'string' ? entry.answer.trim() : '';
  const told = answer ? `**Answer**\n\n${answer}` : '_No answer saved. Turn on "Save /btw answers" in Settings › Claude Code to keep the next ones._';
  return { kind: 'notice', id: entry.uuid, text: `/btw ${question.split('\n')[0]}`, detail: `${question}\n\n${told}`, time: timeOf(entry.timestamp) };
}

type ToolItem = Extract<ChatItem, { kind: 'tool' }>;
/** What a tool's result adds to its item. */
type ToolResult = Pick<ToolItem, 'result' | 'lines' | 'error' | 'images'>;

/** Adds its result to the tool's item at `index`. */
function addResult(items: ChatItem[], index: number, done: ToolResult): void {
  for (const item of items.slice(index, index + 1)) items[index] = { ...item, ...done };
}

class Transcript {
  items: ChatItem[] = [];
  // By the call's id as the transcript writes it.
  private toolIndex = new Map<unknown, number>();
  // Results whose call has not been read: it may come with an earlier page.
  private waiting = new Map<unknown, ToolResult>();
  // Entries without an id are named by their place: in an earlier page, after this too.
  private idPrefix = '';
  private pages = 0;
  // Side questions come with every read, apart from the messages: each is placed
  // once, by its time, and waits while it is older than what has been read.
  private asides = new Map<string, ChatItem>();
  private placed = new Set<string>();
  // A line already shown changed: its answer came.
  private updated = false;

  /** `thinking`: keep Claude's thinking as items of their own (the chat shows them folded). */
  private readonly options: { thinking?: boolean };
  constructor(options: { thinking?: boolean } = {}) {
    this.options = options;
  }

  /** Add the entries read since the last call; returns the items, as a new array if anything changed. */
  add(entries: unknown[]): ChatItem[] {
    let changed = false;
    for (const entry of entries) {
      if (this.addEntry(entry)) changed = true;
    }
    if (this.placeAsides()) changed = true;
    if (this.updated) { this.updated = false; changed = true; }
    if (changed) this.items = [...this.items];
    return this.items;
  }

  /**
   * Put the entries just before the first ones read, a page of earlier
   * messages, ahead of the items; returns them as a new array. The items
   * already there stay the same, so the chat does not draw them again.
   */
  prepend(entries: unknown[]): ChatItem[] {
    const page = new Transcript(this.options);
    page.idPrefix = `${this.idPrefix}before${++this.pages}-`;
    page.add(entries);
    for (const [id, index] of page.toolIndex) {
      const done = this.waiting.get(id);
      if (!done) continue;
      addResult(page.items, index, done);
      this.waiting.delete(id);
    }
    for (const [id, done] of page.waiting) this.waiting.set(id, done);
    const tools = new Map(page.toolIndex);
    for (const [id, index] of this.toolIndex) tools.set(id, index + page.items.length);
    this.toolIndex = tools;
    this.items = [...page.items, ...this.items];
    this.placeAsides();
    return this.items;
  }

  private push(item: ChatItem) {
    this.items.push(item);
    return true;
  }

  private placeAsides(): boolean {
    let changed = false;
    const at = (item: ChatItem) => Date.parse(item.time || '');
    for (const aside of [...this.asides.values()].sort((a, b) => at(a) - at(b))) {
      const first = this.items.find((item) => !Number.isNaN(at(item)));
      if (!first || !(at(aside) >= at(first))) continue;
      let index = this.items.findIndex((item) => at(item) > at(aside));
      if (index < 0) index = this.items.length;
      this.items.splice(index, 0, aside);
      for (const [id, i] of this.toolIndex) if (i >= index) this.toolIndex.set(id, i + 1);
      this.asides.delete(aside.id);
      this.placed.add(aside.id);
      changed = true;
    }
    return changed;
  }

  /** A side question: kept until it is placed; once it is, its line changes when its answer comes. */
  private addAside(entry: Record<string, unknown>): void {
    const aside = sideQuestion(entry);
    if (!aside) return;
    if (!this.placed.has(aside.id)) { this.asides.set(aside.id, aside); return; }
    const index = this.items.findIndex((item) => item.id === aside.id);
    const shown = this.items[index];
    if (shown?.kind === 'notice' && aside.kind === 'notice' && shown.detail !== aside.detail) {
      this.items[index] = aside;
      this.updated = true;
    }
  }

  private addEntry(entry: unknown): boolean {
    if (!isRecord(entry)) return false;
    if (entry.type === 'side-question') { this.addAside(entry); return false; }
    const { type } = entry;
    if ((type !== 'user' && type !== 'assistant') || entry.isMeta) return false;
    const time = timeOf(entry.timestamp);
    const baseId = textOf(entry.uuid || `${this.idPrefix}${this.items.length}`);
    const blocks = blocksOf(fieldsOf(entry.message).content).map(fieldsOf);
    // A message's images go with its text, shown above it in the bubble.
    let images: ChatImage[] | null = null;
    const firstImage = blocks.findIndex((block) => imageOf(block));
    if (firstImage >= 0) images = imagesOf(blocks);
    let changed = false;
    blocks.forEach((block, i) => {
      const id = `${baseId}:${i}`;
      if (block.type === 'text' && typeof block.text === 'string') {
        const notice = taskNotice(entry, block.text);
        if (notice) { changed = this.push({ kind: 'notice', id, ...notice, time }); return; }
        if (type === 'user') {
          const command = slashCommand(block.text);
          if (command) { changed = this.push({ kind: 'command', id, text: command, time }); return; }
          const output = /<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/.exec(block.text)?.[1];
          if (output !== undefined) {
            const last = this.items.at(-1);
            // A new item, not a change to the old one, so the list sees it.
            if (last?.kind === 'command' && last.output === undefined) { this.items[this.items.length - 1] = { ...last, output: stripAnsi(output).trim() }; changed = true; }
            return;
          }
        }
        const text = cleanText(block.text);
        if (!text) return;
        if (isCompactSummary(entry, text)) { changed = this.push({ kind: 'compact', id, text, time }); return; }
        changed = this.push({ kind: type, id, text, ...(images ? { images } : {}), time });
        images = null;
      } else if (block.type === 'thinking' && this.options.thinking) {
        const text = typeof block.thinking === 'string' ? block.thinking.trim() : '';
        if (text) changed = this.push({ kind: 'thinking', id, text, time });
      } else if (block.type === 'tool_use') {
        this.toolIndex.set(block.id, this.items.length);
        const name = textOf(block.name || 'Tool');
        changed = this.push({ kind: 'tool', id: textOf(block.id || id), name, summary: toolSummary(name, block.input), input: block.input, time });
      } else if (block.type === 'tool_result') {
        const shots = imagesOf(block.content);
        const { text, lines } = resultText(block.content);
        const done: ToolResult = { result: text, lines, error: !!block.is_error, ...(shots.length ? { images: shots } : {}) };
        const index = this.toolIndex.get(block.tool_use_id);
        if (index === undefined) { this.waiting.set(block.tool_use_id, done); return; }
        addResult(this.items, index, done);
        changed = true;
      }
    });
    // Images with no text to go with.
    if (images) changed = this.push({ kind: type, id: `${baseId}:${firstImage}`, text: '', images, time });
    return changed;
  }
}

// How Claude Code's compaction summary starts, for transcripts without the isCompactSummary mark.
const COMPACT_SUMMARY = /^This session is being continued from a previous conversation\b/;

/** Whether a transcript entry is the summary a compaction left (Claude Code marks it isCompactSummary). */
function isCompactSummary(entry: unknown, text: string): boolean {
  const { type, isCompactSummary: marked } = fieldsOf(entry);
  return type === 'user' && (marked === true || COMPACT_SUMMARY.test(text));
}

export {
  stripAnsi,
  cleanText,
  toolSummary,
  isCompactSummary,
  Transcript,
};
