// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check of one setting's value, as the main process runs it on every save (part of settings-model.ts). No DOM,
// no Node.
import type { SettingField, PatchContext } from './settings-types';

type Checked = { value: unknown } | { error: string };

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value.trim());
// eslint-disable-next-line no-control-regex -- the control characters are what is looked for
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
// A full path wherever the app runs: from / or ~, a Windows drive (C:\ or C:/) or a share (\\server).
const FULL_PATH = /^(?:[/~]|[A-Za-z]:[\\/]|\\\\)/;

const fail = (error: string): Checked => ({ error });

/**
 * The number of the first line of `typed` that the command guard could not
 * compile once saved (trimmed), or 0. It reads them as agent-forbid.js
 * parseRules does: an empty line or one that starts with # is no rule, and !
 * starts an exception. The number counts the lines as typed.
 */
function brokenExpressionLine(typed: string): number {
  const skipped = typed.slice(0, typed.length - typed.trimStart().length).split(/\r?\n/).length - 1;
  const lines = typed.trim().split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    if (!line.trim() || line.startsWith('#')) continue;
    try {
      // eslint-disable-next-line security/detect-non-literal-regexp -- the user's own expression, compiled to see that it is one: nothing is matched with it here
      new RegExp(line.startsWith('!') ? line.slice(1) : line);
    } catch {
      return skipped + i + 1;
    }
  }
  return 0;
}

function checkInt(field: SettingField, value: unknown): Checked {
  return Number.isInteger(value) && Number(value) >= Number(field.min) && Number(value) <= Number(field.max) ? { value } : fail(`${field.label} must be a whole number from ${field.min} to ${field.max}`);
}

/** What is wrong with a text, `text` being `typed` without the blanks around it, or null. */
function textError(field: SettingField, typed: string, text: string): string | null {
  if (CONTROL.test(text)) return `${field.label} contains unsafe characters`;
  if (!field.multiline && /[\r\n]/.test(text)) return `${field.label} must be a single line`;
  if (text.length > Number(field.maxLength)) return `${field.label} is too long (at most ${field.maxLength} characters)`;
  if (field.kind === 'path' && text !== '' && !FULL_PATH.test(text)) return `${field.label} must be a full path, like ~/Code`;
  const broken = field.expressions ? brokenExpressionLine(typed) : 0;
  return broken ? `${field.label}: line ${broken} is not a regular expression` : null;
}

function checkText(field: SettingField, value: unknown): Checked {
  if (typeof value !== 'string') return fail(`${field.label} must be text`);
  const text = value.trim();
  const error = textError(field, value, text);
  return error === null ? { value: text } : fail(error);
}

function checkChoice(field: SettingField & { kind: 'choice' }, value: unknown, ctx: PatchContext): Checked {
  let values = field.choices.map((c) => c.value);
  if (field.key === 'shellProfile') values = ['auto', ...(ctx.shellProfileIds || [])];
  return values.some((v) => v === value) ? { value } : fail(`Invalid ${field.label}`);
}

function checkColor(field: SettingField, value: unknown): Checked {
  // null is the default accent.
  if (value === null) return { value };
  return isHex(value) ? { value: value.trim().toLowerCase() } : fail(`${field.label} must be a color like #8088ff`);
}

function checkHarnesses(value: unknown, ctx: PatchContext): Checked {
  const known = ctx.harnessIds || [];
  if (!isList(value) || value.some((id) => typeof id !== 'string' || !known.includes(id))) return fail('Unknown CLI agent');
  return { value: [...new Set(value)] };
}

/** The Editor preferences named, each one of `prefNames` and on or off. */
function checkEditorPrefs(value: unknown, prefNames: readonly string[]): Checked {
  const prefs = isObject(value) ? value : {};
  const names = Object.keys(prefs);
  if (!names.length) return fail('Editor preferences must name at least one preference');
  for (const name of names) {
    if (!prefNames.includes(name)) return fail(`Unknown editor preference: ${name}`);
    if (typeof prefs[name] !== 'boolean') return fail(`${name} must be on or off`);
  }
  return { value: Object.fromEntries(names.map((n) => [n, prefs[n]])) };
}

/** One field's value, checked: { value } or { error }. `null` is not handled here. */
function checkValue(field: SettingField, value: unknown, ctx: PatchContext, prefNames: readonly string[]): Checked {
  const { key } = field; // read here: the switch leaves no kind of field for its default
  switch (field.kind) {
    case 'bool':
      return typeof value === 'boolean' ? { value } : fail(`${field.label} must be on or off`);
    case 'int':
      return checkInt(field, value);
    case 'text':
    case 'path':
      return checkText(field, value);
    case 'choice':
      return checkChoice(field, value, ctx);
    case 'color':
      return checkColor(field, value);
    case 'harnesses':
      return checkHarnesses(value, ctx);
    case 'editorPrefs':
      return checkEditorPrefs(value, prefNames);
    default:
      return fail(`Unsupported setting: ${key}`);
  }
}

export { isObject, isList, isHex, checkValue };
