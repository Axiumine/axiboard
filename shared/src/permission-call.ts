// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// permission-call.ts — the tool call that Claude Code asks a permission for, found among those of the conversation that
// have no result yet, and the keys that answer its prompt. A call is told only when it is certain which one is asked for
// and all of it can be shown: a yes given without reading what it is for may do harm.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { commandOf, inputObject } from './chat/tool-details';

/** What a session of Claude Code asks a permission for. `text` is all of it: a command, a file, an address; `why`, the agent's own line about it. */
type PermissionCall = { callId: string; tool: string; text: string; why?: string };

/** A tool call with no result. */
type PendingCall = { id: string; name: string; input?: unknown };

/** Claude's first choice is always the yes for this time only; Escape is its no. */
const ALLOW_KEY = '1';
const DENY_KEY = '\u001b';

/** More than this is read in the terminal. */
const MOST_CHARS = 2000;
/** A subagent asks in the terminal of the session, and its calls are not in this conversation. */
const AGENT_TOOLS = new Set(['Agent', 'Task']);
/** Each has an answer of its own, in the chat. */
const ASKED_APART = new Set(['AskUserQuestion', 'ExitPlanMode']);

/** What a terminal or a screen would not show as it is: control characters, and marks that change the order of the text. */
const HIDDEN = /[^\P{C}\n\t]|[\u2028\u2029]/u;

const FIELDS = ['file_path', 'notebook_path', 'url', 'path', 'query', 'skill'];

/** What the call is for, in full; empty when it cannot be told in words. */
function textOf({ input }: PendingCall): string {
  const fields = inputObject(input) ?? {};
  const named = FIELDS.map((name) => fields[name]).find((value) => typeof value === 'string' && value);
  return commandOf(input) || (typeof named === 'string' ? named : '');
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** How Claude says what it asks: "approve Bash: npm test", "Claude needs your permission to use Bash". */
const ASKS = ['approve ', 'needs your permission to use ', 'needs your permission: '];

/** The tool, and the start of what it is for, in Claude's words. */
function saidIn(words: string): { tool: string | null; about: string } {
  const said = oneLine(words);
  const ask = ASKS.find((start) => said.includes(start));
  if (!ask) return { tool: null, about: '' };
  const [tool = '', ...about] = said.slice(said.indexOf(ask) + ask.length).split(': ');
  return { tool, about: about.join(': ').replace(/(?:…|\.{3})$/, '') };
}

/** More than a line or two is not a reason. */
const MOST_WHY = 200;

/** The reason the call gives (`description`, of a command), when it can be shown as it is. */
function whyOf({ input }: PendingCall): { why?: string } {
  const said = (inputObject(input) ?? {}).description;
  const why = typeof said === 'string' ? oneLine(said) : '';
  return why && why.length <= MOST_WHY && !HIDDEN.test(why) ? { why } : {};
}

/** The one of the `pending` calls that `words` ask a permission for; null when it is not certain, or cannot be shown whole. */
function askedCall(pending: readonly PendingCall[], words: string): PermissionCall | null {
  const { tool, about } = saidIn(words);
  const mayBeAgents = pending.some(({ name }) => AGENT_TOOLS.has(name));
  if (mayBeAgents && !about) return null;
  const found = pending.filter((call) => !ASKED_APART.has(call.name) && !AGENT_TOOLS.has(call.name) && (!tool || call.name === tool) && oneLine(textOf(call)).startsWith(about));
  const [call, another] = found;
  if (!call || another) return null;
  const text = textOf(call).trim();
  return !text || text.length > MOST_CHARS || HIDDEN.test(text) ? null : { callId: call.id, tool: call.name, text, ...whyOf(call) };
}

export type { PendingCall, PermissionCall };
export { ALLOW_KEY, askedCall, DENY_KEY };
