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

/** The fields of `value`, none when it is not an object that holds any. */
function fieldsOf(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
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
  const held: unknown = Reflect.get(Object(value), name);
  return held;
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

/** What a thrown value says: its `message`, or else the value itself as text (null and undefined too). */
function reasonOf(thrown: unknown): string {
  return (thrown === null || thrown === undefined ? '' : messageIn(thrown)) || String(thrown);
}

export { present, isRecord, isObject, isList, isWhole, fieldsOf, fieldsIn, fieldOf, messageOf, messageIn, saidBy, reasonOf, codeOf };
