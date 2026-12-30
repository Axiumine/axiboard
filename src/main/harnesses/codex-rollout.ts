// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a codex rollout holds and who wrote it, as codex.ts, codex-session.ts and codex-viewer.ts read it.

import { basename } from 'node:path';
import { isList, isObject } from '../../common/unknown-values';

/** The payload of one rollout record: only the fields the codex harness reads. */
export interface RolloutPayload {
  type?: string;
  role?: string;
  content?: unknown;
  id?: unknown;
  cwd?: string;
  originator?: string;
  forked_from_id?: string;
  timestamp?: string;
  thread_source?: string;
  parent_thread_id?: unknown;
  agent_path?: unknown;
  agent_nickname?: unknown;
  internal_chat_message_metadata_passthrough?: { content_item_kinds?: unknown };
  call_id?: unknown;
  name?: unknown;
  input?: unknown;
  arguments?: unknown;
  summary?: unknown;
  output?: unknown;
  message?: unknown;
  error?: { message?: unknown };
}

/** One line of a rollout. */
export interface RolloutEntry {
  type?: string;
  timestamp?: string;
  payload?: RolloutPayload;
}

export const ROLLOUT_RE = /^rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;

/**
 * The session id is the uuid suffix of the file name.
 *
 * Deliberately NOT session_meta.session_id: that field is the lineage root, and
 * every resume or fork of a conversation repeats it, so six rollout files on
 * disk here share one value. The file name's uuid is unique per rollout, is
 * what `codex resume <id>` accepts (verified), and is what codex's own
 * session_index.jsonl keys on. Reading it costs no file access.
 */
export function sessionIdFromPath(filePath: string): string | null {
  const m = ROLLOUT_RE.exec(basename(filePath));
  return m?.[1] ?? null;
}

// Codex injects context into the conversation as user-role messages wrapped in
// a tag — <environment_context>, <recommended_plugins>, <turn_aborted>,
// <transcript>. Across every rollout on disk, no genuine user prompt starts
// with one, so this is the line between what the user said and what the CLI
// said on their behalf.
const INJECTED_RE = /^\s*<[a-z_]+>/;
// The project's AGENTS.md comes without a tag.
const AGENTS_RE = /^# AGENTS\.md instructions for [^\n]+\n\n<INSTRUCTIONS>/;

/** Would this user message be taken for codex's own text? Only when it does not say who wrote it (userText). */
function isInjectedText(text: string): boolean {
  return INJECTED_RE.test(text) || AGENTS_RE.test(text);
}

// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- the name codex gives a kind of message part, not a credential
const USER_KIND = 'user.text';

/**
 * Who wrote each part of a message, as codex 0.172.0 says it: USER_KIND is the
 * user, and every other kind in a user message is codex itself. Null when the
 * message does not say it, as in older records.
 */
export function contentKinds(payload: RolloutPayload): string[] | null {
  const kinds = payload.internal_chat_message_metadata_passthrough?.content_item_kinds;
  return isList(kinds) && kinds.every((kind): kind is string => typeof kind === 'string') ? kinds : null;
}

/**
 * What the user wrote in a user message, or null when codex wrote it. The index
 * and the viewer both ask here, so there is only one rule; `textOf` is how each
 * of them reads the text of a content. When the kinds do not match the parts,
 * the whole message is kept: losing what the user wrote is worse than showing
 * too much.
 */
export function userText(payload: RolloutPayload, textOf: (content: unknown) => string): string | null {
  const { content } = payload;
  const kinds = contentKinds(payload);
  if (!kinds) {
    const text = textOf(content);
    return isInjectedText(text) ? null : text;
  }
  if (!kinds.includes(USER_KIND)) return null;
  const isMatch = isList(content) && content.length === kinds.length;
  return textOf(isMatch ? content.filter((_part, i) => kinds[i] === USER_KIND) : content);
}

/**
 * Is this rollout a sub-agent thread rather than a conversation the user had?
 *
 * Any one of these is conclusive; they do not all appear together, and older
 * rollouts carry none of them (correctly, since multi-agent postdates them).
 */
export function isSubagentMeta(payload: RolloutPayload): boolean {
  return payload.thread_source === 'subagent' || !!payload.parent_thread_id || !!payload.agent_path || !!payload.agent_nickname;
}

const isTextPart = (part: unknown): part is { text: string } => isObject(part) && ['text', 'input_text', 'output_text'].some((type) => type === part.type) && typeof part.text === 'string';

export function messageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!isList(content)) return '';
  return content
    .filter(isTextPart)
    .map((c) => c.text)
    .join('\n');
}
