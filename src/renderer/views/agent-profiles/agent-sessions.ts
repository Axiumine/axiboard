// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of one agent as main lists them, and the words for each: in the drawer of its row and on its page.
import { useCallback, useEffect, useState } from 'react';
import type { AgentSessionRow } from '../../../../shared/src/agent-profile';
import { textIn } from '../../../common/unknown-values';
import { openInApp } from '../../app/shell/open-in-app';
import { app, sessionMap } from '../../app/shell/state';
import { useIpcEvent } from '../../state/useIpcEvent';
import { formatDate } from '../../ui/utils';
import { onAgentsChanged } from './agents-store';

export interface SessionList {
  rows: readonly AgentSessionRow[];
  total: number;
  /** false until the first answer. */
  isRead: boolean;
  error: string;
  /** Reads the next page after those there are. */
  more: () => void;
}

interface Read {
  id: string;
  rows: AgentSessionRow[];
  total: number;
  error: string;
}

const NONE = { rows: [], total: 0 };
const UNREAD: Read = { id: '', ...NONE, error: '' };

async function readSessions(id: string, atLeast: number): Promise<Read> {
  const rows: AgentSessionRow[] = [];
  try {
    let total: number;
    // Page by page until there are as many as were on screen.
    do {
      const page = await window.api.getAgentSessions(id, rows.length);
      if ('error' in page) throw new Error(String(page.error));
      rows.push(...page.rows);
      total = page.total;
      if (!page.rows.length) break;
    } while (rows.length < Math.min(atLeast, total));
    return { id, rows, total, error: '' };
  } catch (error) {
    return { id, ...NONE, error: textIn(error) };
  }
}

export function useAgentSessions(id: string): SessionList {
  const [read, setRead] = useState<Read | null>(null);
  const [wanted, setWanted] = useState({ id, count: 1, again: 0 });
  const count = wanted.id === id ? wanted.count : 1;
  useEffect(() => {
    let isCurrent = true;
    void readSessions(id, count).then((next) => {
      if (isCurrent) setRead(next);
    });
    return () => {
      isCurrent = false;
    };
  }, [id, count, wanted.again]);
  useIpcEvent(onAgentsChanged, () => setWanted((now) => ({ ...now, again: now.again + 1 })));
  // What was read for another agent is not this one’s.
  const mine = read?.id === id ? read : UNREAD;
  const shown = mine.rows.length;
  const more = useCallback(() => setWanted((now) => ({ id, count: shown + 1, again: now.again })), [id, shown]);
  return { rows: mine.rows, total: mine.total, isRead: mine !== UNREAD, error: mine.error, more };
}

export const projectName = (projectId: string | null): string => app.cachedProjectTreeAll.projects.find((project) => project.id === projectId)?.name ?? '';

function sessionName(sessionId: string): string {
  const session = sessionMap().get(sessionId);
  return session?.name || session?.summary || 'another session';
}

/** Who started it. */
export function howStarted({ how, fromSessionId }: Pick<AgentSessionRow, 'how' | 'fromSessionId'>): string {
  const from = fromSessionId ? `“${sessionName(fromSessionId)}”` : '';
  if (how === 'asked') return from ? `asked from ${from}` : 'asked by you';
  if (how === 'called') return from ? `asked by the session ${from}` : 'asked by a session';
  return how === 'scheduled' ? 'schedule' : 'started by you';
}

export const sessionTitleOf = (row: Pick<AgentSessionRow, 'title'>): string => row.title || 'New session';

export function sessionAge(startedAt: string): string {
  const at = new Date(startedAt);
  return Number.isNaN(at.getTime()) ? '' : formatDate(at);
}

export const openAgentSession = (sessionId: string): void => openInApp({ kind: 'session', sessionId });
