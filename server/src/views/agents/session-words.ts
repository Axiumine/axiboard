// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a session of an agent reads, in its list and on the overview.
import type { AgentSessionRow } from '@axiboard/shared/agent-profile';
import { howStarted } from '@axiboard/shared/agents-words-overview';
import { plainText, type ListRow } from '../../ui/kit';
import { cliName } from './model';
import { ageOf } from './reads';

export interface SessionNames {
  /** The names of the projects, by their ids. */
  readonly projects: ReadonlyMap<string, string>;
  readonly session: (sessionId: string, gone?: string) => string;
}

/** A row that always has its mark and its words. */
export type SessionRow = ListRow & { readonly mark: string; readonly detail: string };

export function sessionRow(session: AgentSessionRow, names: SessionNames): SessionRow {
  const how = howStarted(session, (id) => names.session(id, 'another session'));
  const detail = plainText([names.projects.get(session.projectId ?? ''), session.cli ? cliName(session.cli) : '', how, session.model, ageOf(session.startedAt)].filter(Boolean).join(' · '));
  const title = plainText(session.title) || 'New session';
  if (session.attention) return { title, detail, mark: '!', tone: 'warning' };
  return { title, detail, mark: session.running ? '●' : '·', tone: session.running ? 'ok' : 'muted' };
}
