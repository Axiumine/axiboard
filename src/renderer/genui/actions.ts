// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Generative UI does when the user acts on it (a button, a submitted form).
// OpenUI hands the app an action event; this turns it into one of two things the app
// already knows: a message for the agent that wrote the UI, or a link opened in the
// system browser. No dependency on OpenUI here, so a view can use it without loading
// the renderer's chunk.
import { maybe } from '../../common/maybe';
import { isList } from '../../common/unknown-values';

/** The fields of OpenUI's ActionEvent that are read. */
export interface GenUiActionEvent {
  type: string;
  humanFriendlyMessage?: string;
  params?: unknown;
  formState?: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `value` as text on a single line: each run of blanks that breaks the line becomes " / " (a line break would send the message early). */
const oneLine = (value: unknown): string =>
  String(value)
    .replace(/\s+/g, (blanks) => (/[\r\n]/.test(blanks) ? ' / ' : blanks))
    .trim();

/** One value as text on a single line, '' for no value. */
function valueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (isList(value)) return value.map(valueText).filter(Boolean).join(', ');
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (typeof value === 'object') {
    try {
      // An object whose toJSON gives nothing has no JSON.
      return maybe(JSON.stringify(value)) ?? '';
    } catch {
      return '';
    }
  }
  return oneLine(value);
}

/** A form field is stored as `{ value, componentType }`; a `$variable` holds its value as it is. */
const fieldValue = (entry: unknown): unknown => (isRecord(entry) && 'value' in entry ? entry.value : entry);

/**
 * The form state as `name: value` lines. The state is `{ form: { field: { value, componentType } } }`
 * for an action of a form, and the whole store (forms and `$variables`) otherwise.
 */
function formLines(formState: unknown): string[] {
  if (!isRecord(formState)) return [];
  const lines: string[] = [];
  const add = (name: string, value: unknown) => {
    const text = valueText(value);
    if (text) lines.push(`${name.replace(/^\$/, '')}: ${text}`);
  };
  for (const [name, entry] of Object.entries(formState)) {
    // A form: its fields are records of their own; a field and a variable are a value.
    if (isRecord(entry) && !('value' in entry) && Object.values(entry).every(isRecord)) {
      for (const [field, fieldEntry] of Object.entries(entry)) add(field, fieldValue(fieldEntry));
    } else {
      add(name, fieldValue(entry));
    }
  }
  return lines;
}

/**
 * The message an action sends to the agent: the button's own message, the form's values
 * one per line (`name: value`), then the action's context. Null for any action that is
 * not a `continue_conversation`, and for one with nothing to say.
 */
export function actionToMessage(event: GenUiActionEvent): string | null {
  if (maybe(event)?.type !== 'continue_conversation') return null;
  const lines: string[] = [];
  const message = (event.humanFriendlyMessage ?? '').trim();
  if (message) lines.push(message);
  lines.push(...formLines(event.formState));
  const context = isRecord(event.params) ? valueText(event.params.context) : '';
  if (context) lines.push(`context: ${context}`);
  return lines.length ? lines.join('\n') : null;
}

/** The address of an `open_url` action, only when it is http or https. */
export function actionUrl(event: GenUiActionEvent): string | null {
  if (maybe(event)?.type !== 'open_url' || !isRecord(event.params)) return null;
  const url = event.params.url;
  if (typeof url !== 'string') return null;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export interface GenUiActionHandlers {
  /** A `continue_conversation`, already as the text for the agent. */
  onSend?: ((text: string) => void) | undefined;
  /** An http(s) link: the system browser (the app's `window.api.openExternal`). */
  openExternal?: (url: string) => unknown;
}

/** Do what an action asks; anything else is ignored with a warning. */
export function handleGenUiAction(event: GenUiActionEvent, handlers: GenUiActionHandlers): void {
  try {
    if (event.type === 'continue_conversation') {
      const text = actionToMessage(event);
      if (text !== null) handlers.onSend?.(text);
      return;
    }
    if (event.type === 'open_url') {
      const url = actionUrl(event);
      if (url) void handlers.openExternal?.(url);
      else console.warn('[genui] open_url ignored: not an http(s) address');
      return;
    }
    console.warn(`[genui] action "${event.type}" ignored`);
  } catch (err) {
    console.warn('[genui] action failed', err);
  }
}
