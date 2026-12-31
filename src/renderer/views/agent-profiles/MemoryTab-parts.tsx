// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small parts of the memory and of the Overview: the bar of the space used, where an entry comes from and the
// scope it has.
import type { ReactElement } from 'react';
import { isEvidenceNote, type AgentMemory } from '../../../../shared/src/agent-knowledge';
import { sessionMap } from '../../app/shell/state';
import { openAgentSession, projectName, sessionAge } from './agent-sessions';
import { usedPercent } from './MemoryTab-model';

export function SpaceBar({ used, budget }: Readonly<{ used: number; budget: number }>): ReactElement {
  const percent = usedPercent(used, budget);
  return (
    <span className="agp-bar" role="meter" aria-label="Memory space used" aria-valuemin={0} aria-valuemax={budget} aria-valuenow={Math.min(used, budget)}>
      <i style={{ width: `${percent}%` }} />
    </span>
  );
}

export function sessionNameOf(sessionId: string): string {
  const session = sessionMap().get(sessionId);
  return session?.name || session?.summary || 'a session';
}

function Source({ entry }: Readonly<{ entry: AgentMemory }>): ReactElement {
  const { sourceSessionId, by } = entry;
  if (!sourceSessionId) return <span>from {by === 'user' ? 'you' : 'a session'}</span>;
  return (
    <button type="button" className="agp-link" onClick={() => openAgentSession(sourceSessionId)}>
      from {sessionNameOf(sourceSessionId)}
    </button>
  );
}

export const scopeName = (projectId: string | null): string => (projectId === null ? 'Everywhere' : projectName(projectId) || 'A project that is gone');

const baseOf = (key: string): string => key.split(/[\\/]/).filter(Boolean).at(-1) ?? key;

/** 'Repository <name>', with its whole key when another of the list has the same name. */
export function repositoryLabel(key: string, among: readonly string[] = []): string {
  const name = baseOf(key);
  const isShared = among.some((other) => other !== key && baseOf(other) === name);
  return isShared ? `Repository ${name} (${key})` : `Repository ${name}`;
}

export const entryScope = ({ projectId, repository }: Pick<AgentMemory, 'projectId' | 'repository'>): string => (repository === null ? scopeName(projectId) : repositoryLabel(repository));

/** Scope, origin, age and what it cites, under the text of an entry. */
export function About({ entry }: Readonly<{ entry: AgentMemory }>): ReactElement {
  return (
    <span className="agp-dim agp-about">
      <span title={entry.repository ?? undefined}>{entryScope(entry)}</span>
      <Source entry={entry} />
      <span>{sessionAge(entry.updatedAt)}</span>
      {entry.evidence.map((one) => (
        <span key={one}>{isEvidenceNote(one) ? one : <code className="agp-mono">{one}</code>}</span>
      ))}
    </span>
  );
}
