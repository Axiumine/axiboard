// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading a value nothing has declared: what was thrown, what a file or a program answered. Looked at instead of
// asserted.

import { present } from './present';

/** An object that holds fields by name: not null, not a list. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether `value` is a list; its items stay unknown, where the built-in guard makes them any. */
function isList(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

/** Object.keys, typed as the object's own keys: for a table this code declares, which has no others. */
function keysOf<T extends object>(table: T): (keyof T & string)[];
function keysOf(table: object): string[] {
  return Object.keys(table);
}

/** The fields of `value`, none when it is not an object that holds any. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/** Whether `value` is an object with a text in each of the fields `names`. */
function holdsTexts(value: unknown, names: readonly string[]): boolean {
  const fields = fieldsOf(value);
  return names.every((name) => typeof fields[name] === 'string');
}

/** The words of what was thrown: its `message`, or itself when it has none. */
function messageOf(thrown: unknown): string {
  return typeof thrown === 'object' && thrown !== null && 'message' in thrown ? String(thrown.message) : String(thrown);
}

/** The `code` of what was thrown, as a system error holds it; undefined when it holds no text there. */
function codeOf(thrown: unknown): string | undefined {
  return typeof thrown === 'object' && thrown !== null && 'code' in thrown && typeof thrown.code === 'string' ? thrown.code : undefined;
}

/** An object with fields to read; a list is one too. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** The fields of `value` when it is an object or a list, else none. */
function fieldsIn(value: unknown): Record<string, unknown> {
  return isObject(value) ? value : {};
}

function isWhole(value: unknown): value is number {
  return Number.isInteger(value);
}

/** `value[name]` as reading it gives it: undefined where there is nothing, a TypeError on null and undefined. */
function fieldOf(value: unknown, name: string): unknown {
  if (value === null || value === undefined) throw new TypeError(`Cannot read properties of ${String(value)} (reading '${name}')`);
  return Reflect.get(Object(value), name);
}

/** The `message` of a thrown value, when it is a text; undefined where it has none. */
function messageIn(thrown: unknown): string | undefined {
  const message = fieldOf(thrown, 'message');
  return typeof message === 'string' ? message : undefined;
}

/** The `message` of a thrown value as a template writes it ('undefined' where it has none). */
function saidBy(thrown: unknown): string {
  return String(fieldOf(thrown, 'message'));
}

/** The `message` of a thrown value, empty (so falsy) where it has no text: for an `error` that is shown only when there is one. */
function textIn(thrown: unknown): string {
  return messageIn(thrown) ?? '';
}

/** What a thrown value says: its `message`, or else the value itself as text (null and undefined too). */
function reasonOf(thrown: unknown): string {
  return (thrown === null || thrown === undefined ? '' : messageIn(thrown)) || String(thrown);
}

/** `value` as text, `empty` where it is empty-handed (absent, null, 0, false): `String(value || empty)`, for what a page or a file sent where a text is asked. */
function textOr(value: unknown, empty = ''): string {
  const sent: unknown = value || empty;
  return String(sent);
}

/** `value` as text, nothing for null and undefined alone: `String(value ?? '')`, where 0 and false are said. */
function textIfAny(value: unknown): string {
  const sent: unknown = value ?? '';
  return String(sent);
}

export { present, textOr, textIfAny, isRecord, isObject, isList, isWhole, holdsTexts, keysOf, fieldsOf, fieldsIn, fieldOf, messageOf, messageIn, textIn, saidBy, reasonOf, codeOf };
