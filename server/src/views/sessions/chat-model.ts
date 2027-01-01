// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A conversation as blocks of text, from the rows the shared model makes of a transcript (chat-groups).
import { toolKind, type ChatRow, type ToolItem } from '@axiboard/shared/chat/chat-groups';
import { planOf } from '@axiboard/shared/chat/file-refs';
import { genUiOf, type GenUiRef } from '@axiboard/shared/chat/genui';
import { questionsOf, replyOf, type Question, type Reply } from '@axiboard/shared/chat/questions';
import { commandOf, diffLines } from '@axiboard/shared/chat/tool-details';
import type { ChatImage, ChatItem } from '@axiboard/shared/chat/transcript';
import { present } from '../../../../src/common/present';
import type { Tone } from '../../ui/kit';

export interface Block {
  readonly key: string;
  readonly tone: Tone;
  readonly text: string;
  /** Drawn as Markdown. */
  readonly markdown?: boolean;
  /** Its lines that begin with + or - are a change. */
  readonly changes?: boolean;
  /** What it was made of; a time has none, and nothing can be done with it. */
  readonly items?: readonly ChatItem[];
  /** Its pictures, as far as they are shown. */
  readonly images?: readonly ChatImage[] | undefined;
  /** The interface the agent showed. */
  readonly ui?: GenUiRef;
}

const MOST_LINES = 40;

const cut = (lines: readonly string[]): string[] => (lines.length > MOST_LINES ? [...lines.slice(0, MOST_LINES), `… ${lines.length - MOST_LINES} more lines`] : [...lines]);

/** What a tool was called with and what it answered, a line each, indented. */
export function toolDetails(tool: ToolItem): string[] {
  const command = commandOf(tool.input);
  const changed = diffLines(tool.name, tool.input, MOST_LINES);
  const lines = [...(command ? [`$ ${command}`] : []), ...changed.lines.map((line) => `${line.sign} ${line.text}`), ...(changed.more ? [`… ${changed.more} more`] : []), ...(tool.result ? cut(tool.result.split('\n')) : [])];
  return lines.map((line) => `    ${line}`);
}

/** Still running, failed, or done. */
function stateOf({ result, error }: ToolItem): string {
  if (result === undefined) return '…';
  return error ? '✕' : '✓';
}

function toolLine(tool: ToolItem): string {
  const count = tool.lines && tool.lines > 1 ? ` (${tool.lines} lines)` : '';
  return `${stateOf(tool)} ${tool.name} ${tool.summary}${count}`;
}

const imagesNote = (count: number): string => `[${count} ${count === 1 ? 'image' : 'images'}]`;

function toolBlock(tool: ToolItem, expanded: boolean): Block {
  const note = tool.images ? [`    ${imagesNote(tool.images.length)}`] : [];
  const lines = [toolLine(tool), ...(expanded ? toolDetails(tool) : []), ...note];
  const kind = toolKind(tool.name);
  return { key: tool.id, tone: tool.error ? 'danger' : 'muted', text: lines.join('\n'), changes: expanded && (kind === 'edit' || kind === 'write'), images: expanded ? tool.images : undefined };
}

/** One option, ticked when it was chosen. */
function optionLine({ label, description }: Question['options'][number], index: number, chosen: boolean): string {
  const about = description ? ` — ${description}` : '';
  return `  ${chosen ? '●' : '○'} ${index + 1}. ${label}${about}`;
}

/** A question with its options numbered, and what was answered to it. */
function questionText(question: Question, at: number, reply: Reply | null): string {
  const answer = reply?.answers[at];
  const header = question.header ? `[${question.header}] ` : '';
  const options = question.options.map((option, index) => optionLine(option, index, !!answer?.chosen.includes(index)));
  const written = answer?.written ? [`  ● ${answer.written}`] : [];
  return [`${header}${question.text}`, ...options, ...written].join('\n');
}

function stateOfQuestion(open: boolean, reply: Reply | null): string {
  if (open) return 'waits for your answer: press q';
  return reply?.state === 'cancelled' ? 'not answered' : '';
}

function questionBlock(item: ToolItem, questions: readonly Question[], open: boolean): Block {
  const reply = replyOf(item, [...questions]);
  const state = stateOfQuestion(open, reply);
  const lines = [...questions.map((question, at) => questionText(question, at, reply)), ...(state ? [state] : [])];
  return { key: item.id, tone: open ? 'warning' : 'text', text: lines.join('\n') };
}

function planBlock(key: string, plan: { title: string; text: string }, open: boolean): Block {
  const ask = open ? '\n\nWaits for your approval: y approve, c ask for changes' : '';
  return { key, tone: open ? 'warning' : 'text', text: `${plan.title}\n\n${plan.text}${ask}`, markdown: true };
}

/** A show_ui call: its title, and why when it failed. The interface itself is drawn from `ui`. */
function uiBlock(key: string, ui: GenUiRef): Block {
  const failed = ui.error === null ? [] : [ui.error];
  return { key, tone: ui.error === null ? 'info' : 'danger', text: [`◇ Interactive UI: ${ui.title}`, ...failed].join('\n'), ui };
}

/** `cards`: a question of the agent shows with its options; else it is a tool row like any other. */
function cardBlock(item: ToolItem, open: boolean, { expanded, cards }: Shown): Block {
  const ui = genUiOf(item);
  if (ui) return uiBlock(item.id, ui);
  const plan = planOf(item);
  if (plan) return planBlock(item.id, plan, open);
  const questions = cards ? questionsOf(item) : null;
  return questions ? questionBlock(item, questions, open) : toolBlock(item, expanded);
}

const userText = (text: string, images: number): string => (images ? `› ${text}\n  ${imagesNote(images)}` : `› ${text}`);

type Quiet = Extract<ChatItem, { kind: 'command' | 'compact' | 'notice' | 'thinking' }>;

/** What is said beside the conversation, with more of it when unfolded. */
function quietBlock(item: Quiet, expanded: boolean): Block {
  const block = (lines: readonly (string | undefined)[], tone: Tone = 'muted'): Block => ({ key: item.id, tone, text: lines.filter(Boolean).join('\n') });
  if (item.kind === 'command') return block([`/ ${item.text}`, expanded ? item.output : '']);
  if (item.kind === 'notice') return block([item.text, expanded ? item.detail : ''], 'info');
  if (item.kind === 'compact') return block(expanded ? ['Compacted:', item.text] : ['The conversation was compacted here']);
  return block([expanded ? `∴ ${item.text}` : '∴ thinking']);
}

/** How one item is drawn: with more of it, and a question as a card or not. */
interface Shown {
  readonly expanded: boolean;
  readonly cards: boolean;
}

function plainBlock(item: ChatItem, open: boolean, shown: Shown): Block {
  if (item.kind === 'user') return { key: item.id, tone: 'accent', text: userText(item.text, item.images?.length ?? 0), images: item.images };
  if (item.kind === 'assistant') return { key: item.id, tone: 'text', text: item.text, markdown: true, images: item.images };
  if (item.kind === 'tool') return cardBlock(item, open, shown);
  return quietBlock(item, shown.expanded);
}

/** What is unfolded: everything, or the rows opened one by one. */
interface Unfolded {
  readonly all: boolean;
  readonly opened: ReadonlySet<string>;
  readonly cards: boolean;
}

function itemBlock(item: ChatItem, open: boolean, { all, opened, cards }: Unfolded): Block {
  return { ...plainBlock(item, open, { expanded: all || opened.has(item.id), cards }), items: [item] };
}

/** A run of tools is one line; opened, the line stays over its steps, so that they can be folded again. */
function groupBlocks(row: Extract<ChatRow, { kind: 'tools' }>, unfolded: Unfolded): Block[] {
  const steps = (): Block[] => row.items.map((item) => itemBlock(item, false, unfolded));
  if (unfolded.all) return steps();
  const open = unfolded.opened.has(row.id);
  const line = `${open ? '▾' : '▸'} ${row.summary}${row.running ? '…' : ''}`;
  const head: Block = { key: row.id, tone: 'muted', text: line, items: row.items };
  return open ? [head, ...steps()] : [head];
}

function rowBlocks(row: ChatRow, unfolded: Unfolded): Block[] {
  if (row.kind === 'time') return [{ key: row.id, tone: 'muted', text: `— ${row.label} —` }];
  return row.kind === 'item' ? [itemBlock(row.item, !!row.open, unfolded)] : groupBlocks(row, unfolded);
}

const NONE: ReadonlySet<string> = new Set();

export const blocksOf = (rows: readonly ChatRow[], expanded: boolean, opened: ReadonlySet<string> = NONE, cards = true): Block[] => rows.flatMap((row) => rowBlocks(row, { all: expanded, opened, cards }));

export function findBlocks(blocks: readonly Block[], query: string): Block[] {
  const wanted = query.toLowerCase();
  return blocks.filter((block) => block.text.toLowerCase().includes(wanted));
}

/** The question, or the plan, that the CLI's prompt shows now. */
export function openPrompt(rows: readonly ChatRow[]): { kind: 'plan'; id: string } | { kind: 'question'; id: string; questions: Question[] } | null {
  const row = rows.find((one) => one.kind === 'item' && one.next);
  if (row?.kind !== 'item') return null;
  const { id } = row.item;
  // Only a plan or a question is marked as the one the prompt shows.
  return planOf(row.item) ? { kind: 'plan', id } : { kind: 'question', id, questions: present(questionsOf(row.item), 'question') };
}
