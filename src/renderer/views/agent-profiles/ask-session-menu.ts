// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of the Ask an agent button of a session and of its pane: ask an agent about it, or put in its prompt the
// request to consult one (ask_agent).
import { openSessions, sessionMap } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import type { MenuEntry } from '../../ui/menu-model';
import { focusChatField } from '../chat/chat-insert';
import { agentMenuRows } from './agent-menu';
import { startableAgents } from './agent-start';
import { agentsData } from './agents-view-state';
import { putInSession } from './ask-insert';
import { askAgentEntries } from './ask-menu';
import { openReview } from './quality-open';

/** The text selected in the session's terminal, else in the page (its Chat). */
function selectionOf(sessionId: string, anchor: Element): string {
  return openSessions.get(sessionId)?.terminal.getSelection() || anchor.ownerDocument.getSelection()?.toString() || '';
}

async function consult(sessionId: string, profileId: string): Promise<void> {
  if (!(await putInSession(sessionId, (how) => window.api.insertAgentRequest(sessionId, profileId, how)))) return;
  const terminal = openSessions.get(sessionId)?.terminal;
  // The cursor goes after what was put there, so that the user ends the sentence and sends it.
  if (terminal?.element?.isConnected && terminal.element.getClientRects().length) terminal.focus();
  else focusChatField(sessionId);
}

/** The agents other sessions can ask, under "Let this session ask…"; none for a shell. */
function consultEntries(sessionId: string): MenuEntry[] {
  if (sessionMap().get(sessionId)?.type === 'terminal') return [];
  const agents = startableAgents(agentsData.get().rows).filter((agent) => agent.callable);
  if (!agents.length) return [];
  const rows = agentMenuRows(agents, (agent) => void consult(sessionId, agent.id));
  return [{ sep: true }, { label: 'Let this session ask…', icon: PICONS.terminal(13), submenu: rows }];
}

export function showAskMenu(sessionId: string, anchor: Element): void {
  const selection = selectionOf(sessionId, anchor);
  const request = { fromSessionId: sessionId, ...(selection.trim() ? { selection } : {}) };
  const judged: MenuEntry[] = [{ sep: true }, { label: 'Ask a review of its work…', icon: PICONS.check(13), onClick: () => void openReview(sessionId) }];
  showContextMenu([{ head: 'Ask about this session' }, ...askAgentEntries(request), ...consultEntries(sessionId), ...judged], { anchor });
}
