// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat's find (ChatView's find bar): the texts each row of the chat
// shows, the folded ones too (a tool's details, a group's calls, the
// thinking, a notice's report, a compaction summary, a plan, a question), and the
// matches of a query in them, in reading order (oldest first). A match
// says which folds to open to show it, outermost first, and which text it is
// in (`key`), so the row can mark it.
//
// The query is the shared text-search's (the editor's find, the desktop's):
// Match Case, Match Whole Word, Use Regular Expression.

import { toolKind, type ChatRow, type ToolItem } from '@axiboard/shared/chat/chat-groups';
import { planOf } from '@axiboard/shared/chat/file-refs';
import { questionsOf, replyOf, type Question } from '@axiboard/shared/chat/questions';
import { commandOf, diffLines } from '@axiboard/shared/chat/tool-details';
import * as TextSearch from '@axiboard/shared/text-search';
import type { ShortenedTool } from './short-paths';

export type ChatFindOptions = { matchCase: boolean; wholeWord: boolean; isRegex: boolean };

/** A text a row shows: `key` names it (`<item id>:<what>`), `folds` are the blocks to open to show it, outermost first. */
export type ChatText = { key: string; text: string; folds: string[] };

/** A match: the row it is in, its text, the folds that hide it and where it is in the text. */
export type ChatMatch = { row: string; key: string; folds: string[]; from: number; to: number };

/** A mark in a text: a match, the current one or not. */
export type FindMark = { from: number; to: number; active: boolean };

export const MATCH_LIMIT = TextSearch.MATCH_LIMIT;

/** A shorter name for an MCP tool: "mcp__browser__screenshot" reads "screenshot". */
export function toolName(name: string): string {
  return name.startsWith('mcp__') ? name.split('__').slice(2).join('__') || name : name;
}

// The sentence Claude Code starts every summary with: the card's title says it.
const SUMMARY_PREAMBLE = /^This session is being continued from a previous conversation[^\n]*\n+/;

/** A compaction summary without the sentence that only says it is one. */
export function summaryBody(text: string): string {
  return (
    text
      .replace(SUMMARY_PREAMBLE, '')
      .replace(/^Summary:\s*\n/, '')
      .trim() || text
  );
}

/** The text of an edit's changed lines as the details show them, one line each: "+  text". */
export function diffText(lines: { sign: string; text: string }[]): string {
  return lines.map((line) => `${line.sign}  ${line.text}`).join('\n');
}

/** What a tool call's details show (ToolRows' Details): the command, the changed lines, the output. */
export function toolDetailTexts(tool: ShortenedTool, folds: string[]): ChatText[] {
  const kind = toolKind(tool.name);
  const diff = kind === 'edit' || kind === 'write' ? diffLines(tool.name, tool.input) : null;
  const command = kind === 'command' ? commandOf(tool.input) : '';
  const out: ChatText[] = [];
  if (tool.wholePath) out.push({ key: `${tool.id}:path`, text: tool.wholePath, folds });
  if (command) out.push({ key: `${tool.id}:command`, text: `$ ${command}`, folds });
  if (diff && diff.lines.length) out.push({ key: `${tool.id}:diff`, text: diffText(diff.lines), folds });
  const read = kind === 'read' && !tool.error && !!tool.lines;
  if (!read && tool.result && (!diff || tool.error)) out.push({ key: `${tool.id}:result`, text: tool.result, folds });
  return out;
}

/** A tool call's row: its name and what it worked on. */
function toolHead(tool: ToolItem, folds: string[]): ChatText[] {
  return [
    { key: `${tool.id}:name`, text: toolName(tool.name), folds },
    { key: `${tool.id}:summary`, text: tool.summary, folds },
  ];
}

/** A question card's texts (QuestionCard), none folded. */
function questionTexts(tool: ToolItem, questions: Question[]): ChatText[] {
  const reply = replyOf(tool, questions);
  return questions.flatMap((question, i) =>
    [
      ['header', question.header],
      ['text', question.text],
      ...question.options.flatMap((option, j) => [
        [`option${j}`, option.label],
        [`description${j}`, option.description],
      ]),
      ['written', reply?.answers[i]?.written ?? ''],
    ].map(([what, text]) => ({ key: `${tool.id}:q${i}:${what}`, text, folds: [] })),
  );
}

/** The texts of one row, in the order it shows them. `questionCards`: a question shows as a card. */
export function rowTexts(row: ChatRow, questionCards = true): ChatText[] {
  if (row.kind === 'time') return [{ key: `${row.id}:label`, text: row.label, folds: [] }];
  if (row.kind === 'tools') {
    const out: ChatText[] = [{ key: `${row.id}:summary`, text: row.summary, folds: [] }];
    for (const item of row.items) {
      if (item.kind === 'tool') out.push(...toolHead(item, [row.id]), ...toolDetailTexts(item, [row.id, item.id]));
      else if (item.kind === 'thinking') out.push({ key: `${item.id}:text`, text: item.text, folds: [row.id, item.id] });
    }
    return out;
  }
  const item = row.item;
  const id = item.id;
  switch (item.kind) {
    case 'user':
    case 'assistant':
      return [{ key: `${id}:text`, text: item.text, folds: [] }];
    case 'command':
      return [
        { key: `${id}:text`, text: item.text, folds: [] },
        { key: `${id}:output`, text: item.output ?? '', folds: [] },
      ];
    case 'compact':
      // Folded, the card shows its first lines only: More shows the rest.
      return [{ key: `${id}:text`, text: summaryBody(item.text), folds: [id] }];
    case 'notice':
      return [
        { key: `${id}:text`, text: item.text, folds: [] },
        { key: `${id}:detail`, text: item.detail ?? '', folds: [id] },
      ];
    case 'thinking':
      return [{ key: `${id}:text`, text: item.text, folds: [id] }];
    case 'tool': {
      const plan = planOf(item);
      if (plan)
        return [
          { key: `${id}:title`, text: plan.title, folds: [] },
          { key: `${id}:plan`, text: plan.text, folds: [id] },
        ];
      const questions = questionCards ? questionsOf(item) : null;
      if (questions) return questionTexts(item, questions);
      return [...toolHead(item, []), ...toolDetailTexts(item, [id])];
    }
  }
}

/** The query as a regular expression, or throws an Error that says what is wrong with the pattern. */
export function chatRegExp(query: string, options: ChatFindOptions): RegExp {
  return TextSearch.documentRegExp({ query, ...options });
}

/** The matches of `regex` in the rows (reading order), at most `limit`; `limited` when there were more. */
export function findInRows(rows: readonly ChatRow[], regex: RegExp, limit = MATCH_LIMIT, questionCards = true): { matches: ChatMatch[]; limited: boolean } {
  const matches: ChatMatch[] = [];
  for (const row of rows) {
    for (const text of rowTexts(row, questionCards)) {
      if (!text.text) continue;
      for (const m of TextSearch.findAllMatches(text.text, regex, null, limit - matches.length + 1)) {
        if (matches.length >= limit) return { matches, limited: true };
        matches.push({ row: row.id, key: text.key, folds: text.folds, from: m.from, to: m.to });
      }
    }
  }
  return { matches, limited: false };
}

/** Where a new query starts: the first match in a row on screen, else the newest one. */
export function startIndex(matches: readonly ChatMatch[], visible: ReadonlySet<string>): number {
  if (!matches.length) return -1;
  const shown = matches.findIndex((m) => visible.has(m.row));
  return shown >= 0 ? shown : matches.length - 1;
}

const same = (a: ChatMatch, b: ChatMatch) => a.key === b.key && a.from === b.from && a.to === b.to;

/**
 * The current match again after the rows changed (a new message): the same
 * one, else the first in its row, else the one at its old place. -1 when
 * there is none.
 */
export function locate(matches: readonly ChatMatch[], current: ChatMatch | null, fallback = 0): number {
  if (!matches.length) return -1;
  if (!current) return -1;
  const exact = matches.findIndex((m) => same(m, current));
  if (exact >= 0) return exact;
  const inRow = matches.findIndex((m) => m.row === current.row);
  if (inRow >= 0) return inRow;
  return Math.max(0, Math.min(fallback, matches.length - 1));
}

/** The next match from `index` in `direction` (1: towards the newest), round the ends. */
export function stepIndex(count: number, index: number, direction: 1 | -1): number {
  if (!count) return -1;
  if (index < 0) return direction > 0 ? 0 : count - 1;
  return (index + direction + count) % count;
}

/** The marks of each text, the current match's marked as such. */
export function marksByText(matches: readonly ChatMatch[], active: number): Map<string, FindMark[]> {
  const out = new Map<string, FindMark[]>();
  matches.forEach((m, i) => {
    let list = out.get(m.key);
    if (!list) {
      list = [];
      out.set(m.key, list);
    }
    list.push({ from: m.from, to: m.to, active: i === active });
  });
  return out;
}

/** The rows with a match: 'active' for the current match's row. */
export function rowHits(matches: readonly ChatMatch[], active: number): Map<string, 'hit' | 'active'> {
  const out = new Map<string, 'hit' | 'active'>();
  for (const m of matches) out.set(m.row, 'hit');
  if (active >= 0 && matches[active]) out.set(matches[active].row, 'active');
  return out;
}

/** The marks of a part [from, to) of a text, from its start: one line of an edit's changed lines. */
export function marksIn(marks: readonly FindMark[] | undefined, from: number, to: number): FindMark[] | undefined {
  if (!marks) return undefined;
  const out: FindMark[] = [];
  for (const m of marks) {
    if (m.to <= from || m.from >= to) continue;
    out.push({ from: Math.max(m.from, from) - from, to: Math.min(m.to, to) - from, active: m.active });
  }
  return out.length ? out : undefined;
}
