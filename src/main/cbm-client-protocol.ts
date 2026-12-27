// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session with codebase-memory-mcp (cbm-client.ts) sends and reads: the errors it rejects with,
// the arguments a tool takes, and the answers as data.

import { fieldsOf, isList } from '../common/unknown-values';

export const PROTOCOL_VERSION = '2025-06-18';

export class CbmError extends Error {
  // declare: no class field, so `data` is an own property only when given.
  declare code: string;
  declare data?: unknown;
  constructor(message: string, code: string, data?: unknown) {
    super(message);
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}

/** A tool result as data: structuredContent, else the text as JSON, else { text }. */
export function toolResult(result: unknown): unknown {
  const { content, isError, structuredContent } = fieldsOf(result);
  const text = (isList(content) ? content : [])
    .map(fieldsOf)
    .filter((c) => c.type === 'text')
    .map((c) => c.text)
    .join('\n');
  if (isError) throw new CbmError(text.trim() || 'codebase-memory-mcp reported an error', 'cbm-tool-error');
  if (structuredContent && typeof structuredContent === 'object') return structuredContent;
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

/** The arguments a tool takes (`known`, from tools/list; undefined when not read), with format: 'json' where it has one. */
export function argumentsFor(known: Set<string> | undefined, args: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args || {})) {
    if (value === undefined || key === 'format') continue;
    if (known && !known.has(key)) continue;
    out[key] = value;
  }
  if (!known || known.has('format')) out.format = 'json';
  return out;
}

/** The arguments each tool declares, from the answer to tools/list. */
export function schemasOf(listed: unknown): Map<string, Set<string>> {
  const schemas = new Map<string, Set<string>>();
  const { tools } = fieldsOf(listed);
  for (const tool of isList(tools) ? tools : []) {
    const { name, inputSchema } = fieldsOf(tool);
    const props = fieldsOf(inputSchema).properties;
    if (typeof name === 'string' && name && props && typeof props === 'object') schemas.set(name, new Set(Object.keys(props)));
  }
  return schemas;
}

/** The words of a prompt's answer: the text of its messages. */
export function promptText(result: unknown): string {
  const { messages } = fieldsOf(result);
  const contents = (isList(messages) ? messages : []).map((m) => fieldsOf(fieldsOf(m).content));
  return contents
    .map((c) => (c.type === 'text' ? c.text : ''))
    .filter(Boolean)
    .join('\n\n');
}
