// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a page sends to the Actions view, checked before it reaches gh, and what GitHub gives as text.

import type { Failed } from './actions-types';
import { isBranchName } from './pull-request-edits';

/** What String() makes of `value`, '' when it is empty. */
export function textOf(value: unknown): string {
  const given: unknown = value || '';
  return String(given);
}

/** Whether `text` holds DEL or a character up to the code `upTo`. */
export const hasControl = (text: string, upTo: number): boolean => Array.from(text).some((c) => c === '\x7f' || c.charCodeAt(0) <= upTo);

// A number, or a string of digits (what a URL or a data- attribute gives).
function numeric(v: unknown): number {
  if (typeof v === 'number') return v;
  return typeof v === 'string' && /^\d{1,16}$/.test(v) ? Number(v) : NaN;
}

export const validId = (v: unknown): number | null => {
  const n = numeric(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
export const validInt = (v: unknown, min: number, max: number): number | null => {
  const n = numeric(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const isWorkflowFile = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._-]{1,200}\.ya?ml$/.test(v);
export const isWorkflowPath = (v: unknown): v is string => typeof v === 'string' && /^\.github\/workflows\/[A-Za-z0-9._-]{1,200}\.ya?ml$/.test(v);
export const isSha = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);

/** A workflow named by its id or its file name ("ci.yml"), as the REST API takes it, or null. */
export function workflowArg(value: unknown): string | null {
  if (validId(value)) return String(validId(value));
  return isWorkflowFile(value) ? value : null;
}

/** A branch or tag name git would take, or a commit. */
export function isRef(v: unknown): v is string {
  return isSha(v) || isBranchName(v);
}

export const bad = (error: string): Failed => ({ error, code: 'bad-request' });
