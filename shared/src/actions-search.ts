// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The run search: its text read into GitHub's qualifiers and words and written back, and what the REST API's run
// list takes of them (part of actions-model.ts). No DOM, no Node.
import { STATUS_FILTERS, QUALIFIERS } from './actions-tables';
import type { ParsedQuery } from './actions-types';
import { textOf } from './text-of';

/** A piece of a search: a qualifier with its value, or a word. The groups of a match are typed as if any could be missing. */
type Token = { key?: string; value?: string | undefined; quoted?: boolean; text?: string | undefined };

function tokens(text: string | null | undefined): Token[] {
  const out: Token[] = [];
  const source = textOf(text || '');
  // Sticky: each piece is read where the one before it ended, so the time it takes grows with the text's length only.
  const re = /\s*(?:(\w+):"([^"]*)"|(\w+):(\S+)|"([^"]*)"|(\S+))/y;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    if (m[1] !== undefined) out.push({ key: m[1].toLowerCase(), value: m[2], quoted: true });
    else if (m[3] !== undefined) out.push({ key: m[3].toLowerCase(), value: m[4] });
    else out.push({ text: m[5] !== undefined ? m[5] : m[6] });
  }
  return out;
}

/**
 * The search box's text as { workflow, event, is, branch, actor, created,
 * text }: GitHub's qualifiers (`workflow:"Deploy site"`, `is:failure`,
 * `created:>=2026-11-01`…) and the words left over. The last of a repeated
 * qualifier counts; an unknown `key:value` stays in the words.
 */
function parseQuery(text: string | null | undefined): ParsedQuery {
  const parsed: ParsedQuery = { text: '' };
  const words: string[] = [];
  for (const token of tokens(text)) {
    if (token.key && QUALIFIERS.includes(token.key)) (parsed as Record<string, string | undefined>)[token.key] = token.value;
    else if (token.key) {
      const value = token.quoted ? `"${token.value}"` : token.value;
      words.push(`${token.key}:${value}`);
    } else words.push(String(token.text));
  }
  parsed.text = words.join(' ');
  return parsed;
}

function quote(value: string): string {
  return /[\s"]/.test(value) ? `"${value.replace(/"/g, '')}"` : value;
}

/** The search box's text for parsed filters, qualifiers first in GitHub's order. */
function queryString(parsed: Partial<ParsedQuery> | null | undefined): string {
  const parts: string[] = [];
  for (const key of QUALIFIERS) {
    const value = parsed && (parsed as Record<string, unknown>)[key];
    if (value !== undefined && value !== null && value !== '') parts.push(`${key}:${quote(textOf(value))}`);
  }
  if (parsed && parsed.text) parts.push(parsed.text);
  return parts.join(' ');
}

/** `text` with one qualifier set to `value`, or taken out when `value` is empty. */
function setQualifier(text: string, key: string, value: string | null | undefined): string {
  const parsed = parseQuery(text);
  if (value === undefined || value === null || value === '') Reflect.deleteProperty(parsed, key);
  else (parsed as Record<string, unknown>)[key] = textOf(value);
  return queryString(parsed);
}

const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}(?:\[bot])?$/;
const DAY = '\\d{4}-\\d{2}-\\d{2}(?:T\\d{2}:\\d{2}(?::\\d{2})?(?:Z|[+-]\\d{2}:\\d{2})?)?';
const CREATED = new RegExp(`^(?:(?:[<>]=?)?${DAY}|${DAY}\\.\\.(?:${DAY}|\\*)|\\*\\.\\.${DAY})$`);

/** Whether `value` may name a branch in the run list's `branch` parameter. */
function isBranchName(value: string): boolean {
  // eslint-disable-next-line no-control-regex -- the control characters are what is looked for: no branch name has one
  return value.length <= 255 && !/[\x00-\x20\x7f~^:?*[\\]/.test(value) && !value.startsWith('-');
}

/** A qualifier the run list takes: the parameter it becomes, how its text is sent, and what is said of one it would not take. */
type RunFilter = { key: 'is' | 'event' | 'branch' | 'actor' | 'created'; param: string; lower?: boolean; takes: (value: string) => boolean; refused: string };

// In the order they are checked, which is the order of the parameters too.
const RUN_FILTERS: readonly RunFilter[] = [
  { key: 'is', param: 'status', lower: true, takes: (value) => STATUS_FILTERS.some((s) => s.value === value), refused: 'is not a state GitHub knows' },
  { key: 'event', param: 'event', lower: true, takes: (value) => /^[a-z_]{1,40}$/.test(value), refused: 'is not an event' },
  { key: 'branch', param: 'branch', takes: isBranchName, refused: 'is not a branch name' },
  { key: 'actor', param: 'actor', takes: (value) => LOGIN.test(value), refused: 'is not a GitHub login' },
  { key: 'created', param: 'created', takes: (value) => CREATED.test(value), refused: 'is not a date GitHub takes (2026-11-01, >=2026-11-01, 2026-11-01..2026-11-15)' },
];

/**
 * What the REST API's run list takes from parsed filters: { params } (actor,
 * branch, event, status, created) and the workflow's name, or { error } for a
 * value GitHub would not take.
 */
function runFilters(parsed: Partial<ParsedQuery> | null | undefined): { params: Record<string, string>; workflow: string | null; error?: undefined } | { error: string; params?: undefined; workflow?: undefined } {
  const p: Partial<ParsedQuery> = parsed || {};
  const params: Record<string, string> = {};
  for (const filter of RUN_FILTERS) {
    const given = p[filter.key];
    if (!given) continue;
    const text = textOf(given);
    const value = filter.lower ? text.toLowerCase() : text;
    if (!filter.takes(value)) return { error: `"${filter.key}:${given}" ${filter.refused}` };
    params[filter.param] = value;
  }
  const workflow = p.workflow ? textOf(p.workflow) : null;
  return { params, workflow };
}

export { parseQuery, queryString, setQualifier, runFilters };
