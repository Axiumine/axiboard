// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// need-words.ts — a thing that waits, in words: the permission that can be answered where the need is listed, with all it
// is for, and what its card says under its title.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { EveryNeed } from './everywhere';
import type { Row, RowButton } from './types';

/** A permission answered in place. `text` is all it is for. */
interface AskedHere {
  sessionId: string;
  callId: string;
  tool: string;
  text: string;
}

/** The permission of a row, when it has the buttons that answer it; its detail is “Tool: what for”. */
function permissionOf({ buttons, detail = '' }: Pick<Row, 'buttons' | 'detail'>): AskedHere | null {
  const action = buttons?.map((button) => button.action).find((one) => one.op === 'answer-permission');
  if (action?.op !== 'answer-permission') return null;
  const at = detail.indexOf(': ');
  return { sessionId: action.sessionId, callId: action.callId, tool: detail.slice(0, at), text: detail.slice(at + 2) };
}

/** What a session asks to do. */
const asksFor = (tool: string): string => (tool === 'Bash' ? 'wants to run' : `wants to use ${tool}`);

/** The title of a permission asked over a conversation. */
const askTitle = (tool: string): string => (tool === 'Bash' ? 'Claude wants to run a command' : `Claude wants to use ${tool}`);

/** What stands under the title of a need: its project, and what it asks. */
function needSub({ project, row }: Pick<EveryNeed, 'project' | 'row'>): string {
  const call = permissionOf(row);
  const asks = call ? asksFor(call.tool) : [row.detail, row.state].filter(Boolean).join(' · ');
  return [project, asks].filter(Boolean).join(' · ');
}

/** The yes stands first, beside the start of the command. */
const yesFirst = (buttons: readonly RowButton[]): RowButton[] => [...buttons].sort((a, b) => Number(b.label === 'Allow') - Number(a.label === 'Allow'));

/** It cannot be answered where it is listed: the session's terminal is where it is. */
const onlyTerminal = (row: Row): boolean => !permissionOf(row) && /^(permission|attention):/.test(row.key);

export type { AskedHere };
export { askTitle, needSub, onlyTerminal, permissionOf, yesFirst };
