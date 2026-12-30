// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an expanded tool row shows: the lines an edit changes, the command a
// shell tool ran. Inputs come as Claude Code writes them, or as Codex's
// arguments (a JSON string) mapped by the desktop.

export type DiffLine = { sign: '+' | '-'; text: string };

/** Whether a value from a transcript's JSON is an object, so that its fields can be read. */
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object';

/** The fields of such a value: none when it is not an object. */
const fieldsOf = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

/** Whether such a value is a list; what is in it is still to be read. */
const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** A tool's input as an object: Codex passes its arguments as JSON text. */
function inputObject(input: unknown): Record<string, unknown> | null {
  if (isRecord(input)) return input;
  if (typeof input === 'string') {
    try {
      const parsed: unknown = JSON.parse(input);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

const linesOf = (text: unknown) => (typeof text === 'string' && text ? text.replace(/\n$/, '').split('\n') : []);

type Add = (sign: '+' | '-', text: unknown) => void;

const addEdit = (value: Record<string, unknown>, add: Add): void => {
  add('-', value.old_string);
  add('+', value.new_string);
};

type Changes = (value: Record<string, unknown>, add: Add) => void;

// What each tool whose input has fields removes and adds.
const CHANGES: ReadonlyMap<string, Changes> = new Map<string, Changes>([
  ['Edit', addEdit],
  [
    'MultiEdit',
    (value, add) => {
      if (isList(value.edits)) for (const edit of value.edits) addEdit(fieldsOf(edit), add);
    },
  ],
  ['Write', (value, add) => add('+', value.content)],
  ['NotebookEdit', (value, add) => add('+', value.new_source)],
]);

/** The text of a patch: Codex passes it as it is, or in a field. */
const patchOf = (input: unknown, value: Record<string, unknown> | null): unknown => (typeof input === 'string' && !value ? input : (value?.input ?? value?.patch ?? ''));

/** Adds the lines a patch removes and adds, without the lines that head its files. */
function addPatch(patch: unknown, lines: DiffLine[]): void {
  for (const line of linesOf(patch)) {
    if (/^(\+\+\+|---|\*\*\*)/.test(line)) continue;
    if (line.startsWith('+')) lines.push({ sign: '+', text: line.slice(1) });
    else if (line.startsWith('-')) lines.push({ sign: '-', text: line.slice(1) });
  }
}

/** The lines an Edit, MultiEdit, Write or patch removes and adds, at most `max` of them, and how many more there are. */
function diffLines(name: string, input: unknown, max = 60): { lines: DiffLine[]; more: number } {
  const lines: DiffLine[] = [];
  const add: Add = (sign, text) => {
    for (const line of linesOf(text)) lines.push({ sign, text: line });
  };
  const value = inputObject(input);
  if (name === 'apply_patch') addPatch(patchOf(input, value), lines);
  else if (value) CHANGES.get(name)?.(value, add);
  return { lines: lines.slice(0, max), more: Math.max(0, lines.length - max) };
}

/** The command a shell tool ran: Bash's `command`, or Codex's `cmd` / argv (the script of `bash -lc`). */
function commandOf(input: unknown): string {
  const value = inputObject(input);
  if (!value) return '';
  const command = value.command ?? value.cmd;
  if (typeof command === 'string') return command;
  if (isList(command)) {
    const shell = command.length === 3 && /(^|\/)(ba|z)?sh$/.test(String(command[0])) && /^-l?c$/.test(String(command[1]));
    return shell ? String(command[2]) : command.join(' ');
  }
  return '';
}

export { isRecord, fieldsOf, isList, inputObject, diffLines, commandOf };
