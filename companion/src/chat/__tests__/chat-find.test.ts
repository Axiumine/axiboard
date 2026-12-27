// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { groupTools } from '@axiboard/shared/chat/chat-groups';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { chatRegExp, findInRows, locate, marksByText, marksIn, rowHits, rowTexts, startIndex, stepIndex, summaryBody, toolName, type ChatFindOptions } from '../chat-find';

const OFF: ChatFindOptions = { matchCase: false, wholeWord: false, isRegex: false };

const ITEMS: ChatItem[] = [
  { kind: 'user', id: 'u1', text: 'Fix the Needle in app.ts' },
  { kind: 'assistant', id: 'a1', text: 'Looking for the **needle** now.' },
  // Two calls in a row: one group, folded.
  { kind: 'tool', id: 't1', name: 'Bash', summary: 'grep needles', input: { command: 'grep -rn needle src' }, result: 'src/app.ts:3: const needle = 1;' },
  { kind: 'thinking', id: 'k1', text: 'The needle is in app.ts' },
  { kind: 'tool', id: 't2', name: 'Edit', summary: 'app.ts', input: { file_path: '/w/app.ts', old_string: 'needle = 1', new_string: 'needle = 2' }, result: 'ok' },
  { kind: 'assistant', id: 'a2', text: 'Done.' },
  // One call on its own: a row of its own, folded too.
  { kind: 'tool', id: 't3', name: 'mcp__browser__screenshot', summary: 'page', result: 'haystack and needle' },
  { kind: 'notice', id: 'n1', text: 'Task finished', detail: 'The report says needle.' },
  { kind: 'compact', id: 'c1', text: 'This session is being continued from a previous conversation that ran out of context.\nSummary:\nWe found the needle.' },
];
const ROWS = groupTools(ITEMS);
const find = (query: string, options: Partial<ChatFindOptions> = {}) => findInRows(ROWS, chatRegExp(query, { ...OFF, ...options })).matches;

describe("the texts of the chat's rows", () => {
  it('has what each row shows, and what its folds hide with the folds to open', () => {
    const group = ROWS.find((row) => row.kind === 'tools')!;
    expect(group.id).toBe('tools:t1');
    const texts = rowTexts(group);
    expect(texts[0]).toEqual({ key: 'tools:t1:summary', text: group.kind === 'tools' ? group.summary : '', folds: [] });
    expect(texts.find((t) => t.key === 't1:command')).toEqual({ key: 't1:command', text: '$ grep -rn needle src', folds: ['tools:t1', 't1'] });
    expect(texts.find((t) => t.key === 't1:name')!.folds).toEqual(['tools:t1']);
    expect(texts.find((t) => t.key === 'k1:text')!.folds).toEqual(['tools:t1', 'k1']);
    // An edit shows its changed lines, not its result.
    expect(texts.find((t) => t.key === 't2:diff')!.text).toBe('-  needle = 1\n+  needle = 2');
    expect(texts.find((t) => t.key === 't2:result')).toBeUndefined();
  });

  it("folds the notice's report and the summary, and names an MCP tool shortly", () => {
    const notice = ROWS.find((row) => row.id === 'n1')!;
    expect(rowTexts(notice)).toEqual([
      { key: 'n1:text', text: 'Task finished', folds: [] },
      { key: 'n1:detail', text: 'The report says needle.', folds: ['n1'] },
    ]);
    expect(rowTexts(ROWS.find((row) => row.id === 'c1')!)[0]).toEqual({ key: 'c1:text', text: 'We found the needle.', folds: ['c1'] });
    expect(toolName('mcp__browser__screenshot')).toBe('screenshot');
    expect(summaryBody('Summary:\nNothing else')).toBe('Nothing else');
  });
});

describe('the matches of a query', () => {
  it('come in reading order, in folded text too', () => {
    const keys = find('needle').map((m) => m.key);
    expect(keys).toEqual(['u1:text', 'a1:text', 't1:summary', 't1:command', 't1:result', 'k1:text', 't2:diff', 't2:diff', 't3:result', 'n1:detail', 'c1:text']);
    expect(find('needle').find((m) => m.key === 'n1:detail')!.folds).toEqual(['n1']);
  });

  it('follow Match Case, Whole Word and Regex', () => {
    expect(find('Needle', { matchCase: true }).map((m) => m.key)).toEqual(['u1:text']);
    // "needles" is not the whole word.
    expect(find('needle', { wholeWord: true }).some((m) => m.key === 't1:summary')).toBe(false);
    expect(find('needle = \\d', { isRegex: true }).map((m) => m.key)).toEqual(['t1:result', 't2:diff', 't2:diff']);
    // Without Regex the pattern is plain text.
    expect(find('needle = \\d')).toEqual([]);
  });

  it('say what is wrong with a pattern', () => {
    expect(() => chatRegExp('(', { ...OFF, isRegex: true })).toThrow(/Invalid regular expression/);
  });

  it('stop at the limit and say so', () => {
    const { matches, limited } = findInRows(ROWS, chatRegExp('e', OFF), 5);
    expect(matches).toHaveLength(5);
    expect(limited).toBe(true);
    expect(findInRows(ROWS, chatRegExp('haystack', OFF), 5).limited).toBe(false);
  });
});

describe('going from match to match', () => {
  const matches = find('needle');

  it('starts at a match on screen, else at the newest', () => {
    expect(startIndex(matches, new Set(['t3']))).toBe(8);
    expect(startIndex(matches, new Set(['nothing']))).toBe(matches.length - 1);
    expect(startIndex([], new Set())).toBe(-1);
  });

  it('goes round the ends', () => {
    expect(stepIndex(3, 2, 1)).toBe(0);
    expect(stepIndex(3, 0, -1)).toBe(2);
    expect(stepIndex(3, -1, 1)).toBe(0);
    expect(stepIndex(3, -1, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(-1);
  });

  it('keeps the current match when the rows change', () => {
    const current = matches[4];
    const more = findInRows([{ kind: 'item', id: 'u0', item: { kind: 'user', id: 'u0', text: 'needle first' } }, ...ROWS], chatRegExp('needle', OFF)).matches;
    expect(more[locate(more, current)]).toEqual(current);
    // Gone: the first match of its row, else where it was.
    expect(locate(matches, { ...current, from: 999, to: 1000 })).toBe(matches.findIndex((m) => m.row === current.row));
    expect(locate(matches, { ...current, row: 'gone', key: 'gone', from: 0, to: 1 }, 3)).toBe(3);
    expect(locate(matches, null)).toBe(-1);
  });
});

describe('the marks', () => {
  it("mark each text's matches and the current one, and the rows that have one", () => {
    const matches = find('needle');
    const marks = marksByText(matches, 6);
    expect(marks.get('t2:diff')).toEqual([
      { from: 3, to: 9, active: true },
      { from: 17, to: 23, active: false },
    ]);
    const hits = rowHits(matches, 6);
    expect(hits.get('tools:t1')).toBe('active');
    expect(hits.get('u1')).toBe('hit');
    expect(hits.has('a2')).toBe(false);
  });

  it("cut a text's marks to one of its lines", () => {
    const marks = [
      { from: 3, to: 9, active: true },
      { from: 17, to: 23, active: false },
    ];
    expect(marksIn(marks, 0, 12)).toEqual([{ from: 3, to: 9, active: true }]);
    expect(marksIn(marks, 13, 25)).toEqual([{ from: 4, to: 10, active: false }]);
    expect(marksIn(marks, 9, 13)).toBeUndefined();
    expect(marksIn(undefined, 0, 5)).toBeUndefined();
  });
});
