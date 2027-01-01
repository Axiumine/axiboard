// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an action on an interface an agent showed (show_ui) sends: the message for the agent that wrote it, or the
// address to open. The desktop draws the interface with OpenUI and the terminal with its own elements: both say the same.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** The fields of OpenUI's ActionEvent that are read. */
type GenUiActionEvent = {
  type: string;
  humanFriendlyMessage?: string;
  params?: unknown;
  formState?: unknown;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** `value` as text on a single line: each run of blanks that breaks the line becomes " / " (a line break would send the message early). */
const oneLine = (value: unknown): string =>
  String(value)
    .replace(/\s+/g, (blanks) => (/[\r\n]/.test(blanks) ? ' / ' : blanks))
    .trim();

/** An object as JSON, '' when it has none. */
function jsonText(value: object): string {
  try {
    // An object whose toJSON gives nothing has no JSON, whatever the type of stringify says.
    const text: unknown = JSON.stringify(value);
    return typeof text === 'string' ? text : '';
  } catch {
    return '';
  }
}

/** One value as text on a single line, '' for no value. */
function valueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (isList(value)) return value.map(valueText).filter(Boolean).join(', ');
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (typeof value === 'object') return jsonText(value);
  return oneLine(value);
}

/** A form field is stored as `{ value, componentType }`; a `$variable` holds its value as it is. */
const fieldValue = (entry: unknown): unknown => (isRecord(entry) && 'value' in entry ? entry['value'] : entry);

/** A form: its fields are records of their own; a field and a variable are a value. */
const isForm = (entry: unknown): entry is Record<string, unknown> => isRecord(entry) && !('value' in entry) && Object.values(entry).every(isRecord);

/** One `name: value` line, none for no value. */
function lineOf(name: string, value: unknown): string[] {
  const text = valueText(value);
  return text ? [`${name.replace(/^\$/, '')}: ${text}`] : [];
}

/**
 * The form state as `name: value` lines. The state is `{ form: { field: { value, componentType } } }`
 * for an action of a form, and the whole store (forms and `$variables`) otherwise.
 */
function formLines(formState: unknown): string[] {
  if (!isRecord(formState)) return [];
  return Object.entries(formState).flatMap(([name, entry]) => {
    if (!isForm(entry)) return lineOf(name, fieldValue(entry));
    return Object.entries(entry).flatMap(([field, own]) => lineOf(field, fieldValue(own)));
  });
}

/**
 * The message an action sends to the agent: the button's own message, the form's values
 * one per line (`name: value`), then the action's context. Null for any action that is
 * not a `continue_conversation`, and for one with nothing to say.
 */
function actionToMessage(event: GenUiActionEvent): string | null {
  if (event.type !== 'continue_conversation') return null;
  const message = (event.humanFriendlyMessage ?? '').trim();
  const context = isRecord(event.params) ? valueText(event.params['context']) : '';
  const lines = [...(message ? [message] : []), ...formLines(event.formState), ...(context ? [`context: ${context}`] : [])];
  return lines.length ? lines.join('\n') : null;
}

/** What is read of an address: the caller's `new URL`, which this module has not (no DOM, no Node). */
type ReadAddress = (text: string) => { protocol: string; href: string };

/** The address of an `open_url` action, only when it is http or https. */
function actionUrl(event: GenUiActionEvent, read: ReadAddress): string | null {
  if (event.type !== 'open_url' || !isRecord(event.params)) return null;
  const url = event.params['url'];
  if (typeof url !== 'string') return null;
  try {
    const parsed = read(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export { actionToMessage, actionUrl };
export type { GenUiActionEvent };
