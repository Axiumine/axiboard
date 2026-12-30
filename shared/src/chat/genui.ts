// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The generative UI a session put in front of the user: a `show_ui` call of
// the `axiboard` MCP server, read from the chat items. The desktop's chat
// draws it as a card with the UI in it; the main process answers the call with
// `Shown to the user in Axiboard: axiboard-ui://<id> (<title>)`, and the id
// opens the saved UI later.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import { inputObject } from './tool-details';
import type { ChatItem } from './transcript';

/** A `show_ui` call, with what became of it. */
export type GenUiRef = {
  /** The title the call gave (input.title). */
  title: string;
  /** The UI as OpenUI Lang (input.ui). */
  source: string;
  /** The id in the result (`axiboard-ui://<id>`); null while the call runs and when it failed. */
  id: string | null;
  /** The text of the result when it is an error, else null. */
  error: string | null;
  /** The call has no result yet. */
  running: boolean;
};

/** The id in the result of show_ui, as the source of a RegExp: ten letters and digits. */
const GENUI_ID_PATTERN = 'axiboard-ui://([A-Za-z0-9]{10})';

/**
 * How the call's name reads in the transcript entries the desktop returns, per CLI:
 *   Claude Code  mcp__axiboard__show_ui
 *   OpenCode     axiboard_show_ui   (its MCP tools are <server>_<tool>), or
 *                axiboard_app_show_ui when the user's own configuration already
 *                has a server named axiboard (opencode-mcp-host.ts, CONFIG_CLASH)
 *   Codex        mcp__axiboard__show_ui, or show_ui alone when the rollout
 *                names the server in a separate namespace field, which the
 *                desktop's mapping does not carry over
 */
const SHOW_UI = /^(?:show_ui|mcp__axiboard__show_ui|axiboard_show_ui|axiboard_app_show_ui)$/;

/** Whether a tool name is a show_ui call of the axiboard server, in any CLI's naming. */
function isShowUiName(name: string): boolean {
  return SHOW_UI.test(name);
}

/** The first `axiboard-ui://<id>` in a text, as its id. */
function genUiIdIn(text: string): string | null {
  return new RegExp(GENUI_ID_PATTERN).exec(text)?.[1] ?? null;
}

/** The title and the UI a call gave. */
function givenBy(input: unknown): Pick<GenUiRef, 'title' | 'source'> {
  const value = inputObject(input);
  const title = typeof value?.title === 'string' ? value.title.trim() : '';
  const source = typeof value?.ui === 'string' ? value.ui : '';
  return { title: title || 'Interactive UI', source };
}

/** What became of a call: the id of the UI it showed, or its error. */
function outcomeOf(item: Extract<ChatItem, { kind: 'tool' }>): Pick<GenUiRef, 'id' | 'error' | 'running'> {
  const running = item.result === undefined;
  const result = item.result ?? '';
  if (!running && item.error === true) return { id: null, error: result.trim() || 'The tool returned an error.', running };
  return { id: running ? null : genUiIdIn(result), error: null, running };
}

/** The generative UI a tool item is the call of, or null for any other item. */
function genUiOf(item: ChatItem): GenUiRef | null {
  if (item.kind !== 'tool' || !isShowUiName(item.name)) return null;
  return { ...givenBy(item.input), ...outcomeOf(item) };
}

export { GENUI_ID_PATTERN, isShowUiName, genUiIdIn, genUiOf };
