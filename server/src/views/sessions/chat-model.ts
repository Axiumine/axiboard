// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A conversation as blocks of text, from the rows the shared model makes of a transcript (chat-groups).
import type { ChatRow, ToolItem } from '@axiboard/shared/chat/chat-groups';
import { planOf } from '@axiboard/shared/chat/file-refs';
import { questionsOf, replyOf, type Question, type Reply } from '@axiboard/shared/chat/questions';
import { commandOf, diffLines } from '@axiboard/shared/chat/tool-details';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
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

function toolLine(tool: ToolItem): string {
  const count = tool.lines && tool.lines > 1 ? ` (${tool.lines} lines)` : '';
  const state = tool.result === undefined ? '…' : tool.error ? '✕' : '✓';
  return `${state} ${tool.name} ${tool.summary}${count}`;
}

const toolBlock = (tool: ToolItem, expanded: boolean): Block => ({ key: tool.id, tone: tool.error ? 'danger' : 'muted', text: [toolLine(tool), ...(expanded ? toolDetails(tool) : [])].join('\n') });

/** A question with its options numbered, and what was answered to it. */
function questionText(question: Question, at: number, reply: Reply | null): string {
  const answer = reply?.answers[at];
  const options = question.options.map((option, index) => `  ${answer?.chosen.includes(index) ? '●' : '○'} ${index + 1}. ${option.label}${option.description ? ` — ${option.description}` : ''}`);
  return [`${question.header ? `[${question.header}] ` : ''}${question.text}`, ...options, ...(answer?.written ? [`  ● ${answer.written}`] : [])].join('\n');
}

function questionBlock(item: ToolItem, questions: readonly Question[], open: boolean): Block {
  const reply = replyOf(item, [...questions]);
  const state = open ? 'waits for your answer: press q' : reply?.state === 'cancelled' ? 'not answered' : '';
  return { key: item.id, tone: open ? 'warning' : 'text', text: [...questions.map((question, at) => questionText(question, at, reply)), ...(state ? [state] : [])].join('\n') };
}

function cardBlock(item: ToolItem, open: boolean, expanded: boolean): Block {
  const plan = planOf(item);
  if (plan) return { key: item.id, tone: open ? 'warning' : 'text', text: `${plan.title}\n\n${plan.text}${open ? '\n\nWaits for your approval: y approve, c ask for changes' : ''}`, markdown: true };
  const questions = questionsOf(item);
  return questions ? questionBlock(item, questions, open) : toolBlock(item, expanded);
}

function itemBlock(item: ChatItem, open: boolean, expanded: boolean): Block {
  switch (item.kind) {
    case 'user':
      return { key: item.id, tone: 'accent', text: `› ${item.text}${item.images?.length ? `\n  [${item.images.length} image${item.images.length === 1 ? '' : 's'}]` : ''}` };
    case 'assistant':
      return { key: item.id, tone: 'text', text: item.text, markdown: true };
    case 'command':
      return { key: item.id, tone: 'muted', text: [`/ ${item.text}`, ...(expanded && item.output ? [item.output] : [])].join('\n') };
    case 'compact':
      return { key: item.id, tone: 'muted', text: expanded ? `Compacted:\n${item.text}` : 'The conversation was compacted here' };
    case 'notice':
      return { key: item.id, tone: 'info', text: [item.text, ...(expanded && item.detail ? [item.detail] : [])].join('\n') };
    case 'thinking':
      return { key: item.id, tone: 'muted', text: expanded ? `∴ ${item.text}` : '∴ thinking' };
    default:
      return cardBlock(item, open, expanded);
  }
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
export function openPrompt(rows: readonly ChatRow[]): { kind: 'plan' } | { kind: 'question'; questions: Question[] } | null {
  const row = rows.find((one) => one.kind === 'item' && one.next);
  if (row?.kind !== 'item') return null;
  if (planOf(row.item)) return { kind: 'plan' };
  const questions = questionsOf(row.item);
  return questions ? { kind: 'question', questions } : null;
}
