// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// tasks.ts — the boxes to tick of a Markdown text, so that one can be ticked where the text is only read: its line changes
// and nothing else does. A box in a block of code is not one.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** A line of a list that begins with a box: what is before the mark, and the mark. */
const TASK = /^((?:[ \t]|>)*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])(?=\](?:[ \t]|$))/;
const FENCE = /^(?:[ \t]|>)*(`{3,}|~{3,})/;

interface TaskLine {
  /** The place of its line in the text. */
  line: number;
  isDone: boolean;
}

/** The boxes of a text, in order. */
function tasksIn(text: string): TaskLine[] {
  const tasks: TaskLine[] = [];
  let fence = '';
  for (const [line, words] of text.split('\n').entries()) {
    const mark = FENCE.exec(words)?.[1] ?? '';
    if (fence) {
      if (mark.startsWith(fence)) fence = '';
    } else if (mark) fence = mark;
    else {
      const task = TASK.exec(words);
      if (task) tasks.push({ line, isDone: task[2] !== ' ' });
    }
  }
  return tasks;
}

/**
 * The text with one of its boxes ticked or not. `of` is how many boxes its reader sees: when the text has another number of
 * them nothing is changed, as the one that was pressed may be any. Null then, and where there is no such box.
 */
function withTask(text: string, { at, of, isDone }: { at: number; of: number; isDone: boolean }): string | null {
  const tasks = tasksIn(text);
  const task = tasks[at];
  if (!task || tasks.length !== of) return null;
  const mark = isDone ? 'x' : ' ';
  const lines = text.split('\n');
  return lines.map((line, index) => (index === task.line ? line.replace(TASK, `$1${mark}`) : line)).join('\n');
}

export { tasksIn, withTask };
