// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a value of an answer or an event is an object whose fields can be read, or a list.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

/** As Array.isArray, without making an `any` of the items. */
const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

export { isRecord, isList };
