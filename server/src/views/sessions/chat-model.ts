// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A conversation as blocks of text, from the rows the shared model makes of a transcript (chat-groups).
import type { ChatRow, ToolItem } from '@axiboard/shared/chat/chat-groups';
import { planOf } from '@axiboard/shared/chat/file-refs';
import { questionsOf, replyOf, type Question, type Reply } from '@axiboard/shared/chat/questions';
import { commandOf, diffLines } from '@axiboard/shared/chat/tool-details';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { present } from '../../../../src/common/present';
import type { Tone } from '../../ui/kit';

export interface Block {
  readonly key: string;
  readonly tone: Tone;
  readonly text: string;
  /** Drawn as Markdown. */
  readonly markdown?: boolean;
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

const toolBlock = (tool: ToolItem, expanded: boolean): Block => ({ key: tool.id, tone: tool.error ? 'danger' : 'muted', text: [toolLine(tool), ...(expanded ? toolDetails(tool) : [])].join('\n') });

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

function cardBlock(item: ToolItem, open: boolean, expanded: boolean): Block {
  const plan = planOf(item);
  if (plan) return planBlock(item.id, plan, open);
  const questions = questionsOf(item);
  return questions ? questionBlock(item, questions, open) : toolBlock(item, expanded);
}

function userText(text: string, images: number): string {
  if (!images) return `› ${text}`;
  const word = images === 1 ? 'image' : 'images';
  return `› ${text}\n  [${images} ${word}]`;
}

type Quiet = Extract<ChatItem, { kind: 'command' | 'compact' | 'notice' | 'thinking' }>;

/** What is said beside the conversation, with more of it when unfolded. */
function quietBlock(item: Quiet, expanded: boolean): Block {
  const block = (lines: readonly (string | undefined)[], tone: Tone = 'muted'): Block => ({ key: item.id, tone, text: lines.filter(Boolean).join('\n') });
  if (item.kind === 'command') return block([`/ ${item.text}`, expanded ? item.output : '']);
  if (item.kind === 'notice') return block([item.text, expanded ? item.detail : ''], 'info');
  if (item.kind === 'compact') return block(expanded ? ['Compacted:', item.text] : ['The conversation was compacted here']);
  return block([expanded ? `∴ ${item.text}` : '∴ thinking']);
}

function itemBlock(item: ChatItem, open: boolean, expanded: boolean): Block {
  if (item.kind === 'user') return { key: item.id, tone: 'accent', text: userText(item.text, item.images?.length ?? 0) };
  if (item.kind === 'assistant') return { key: item.id, tone: 'text', text: item.text, markdown: true };
  if (item.kind === 'tool') return cardBlock(item, open, expanded);
  return quietBlock(item, expanded);
}

function rowBlocks(row: ChatRow, expanded: boolean): Block[] {
  if (row.kind === 'time') return [{ key: row.id, tone: 'muted', text: `— ${row.label} —` }];
  if (row.kind === 'item') return [itemBlock(row.item, !!row.open, expanded)];
  if (!expanded) return [{ key: row.id, tone: 'muted', text: `▸ ${row.summary}${row.running ? '…' : ''}` }];
  return row.items.map((item) => itemBlock(item, false, expanded));
}

export const blocksOf = (rows: readonly ChatRow[], expanded: boolean): Block[] => rows.flatMap((row) => rowBlocks(row, expanded));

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
