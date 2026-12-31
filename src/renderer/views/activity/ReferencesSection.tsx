// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "N references no longer valid": the paths and scripts that the project's CLAUDE.md and AGENTS.md, and the memories
// and skills of its agents, cite and that are gone. Found with no model; read as the tab is drawn.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentInvalidReference } from '../../../common/ipc/agents-facts-api';
import { INVALID_REFERENCES_HINT } from '../../../../shared/src/agents-knowledge-memory';
import { times } from '../../../../shared/src/activity-text';
import { projectWindow } from '../../app/shell/state';
import { openAgentPage } from '../agent-profiles/agents-page';

function useInvalidReferences(projectId: string): AgentInvalidReference[] {
  const [found, setFound] = useState<AgentInvalidReference[]>([]);
  useEffect(() => {
    let isCurrent = true;
    const show = (next: AgentInvalidReference[]): void => {
      if (isCurrent) setFound(next);
    };
    window.api.getInvalidReferences(projectId).then(
      (answer) => show(Array.isArray(answer) ? answer : []),
      () => show([]),
    );
    return () => {
      isCurrent = false;
    };
  }, [projectId]);
  return found;
}

export function ReferencesSection({ projectId }: Readonly<{ projectId: string }>): ReactElement | null {
  const found = useInvalidReferences(projectId);
  // A project's own window has no Agents tab to open.
  const canOpen = !projectWindow();
  if (!found.length) return null;
  return (
    <section className="ac-section" id="ac-references">
      <h3 className="ac-h">{times(found.length, 'reference')} no longer valid</h3>
      <p className="ac-hint">{INVALID_REFERENCES_HINT}</p>
      <ul className="ac-card ac-signal-list">
        {found.map(({ where, profileId, tab, text }) => (
          <li key={`${where}:${text}`}>
            <button type="button" className="ac-signal" disabled={profileId === null || !canOpen} onClick={() => openAgentPage(profileId, tab ?? undefined)}>
              <span className="ac-signal-subject" title={text}>
                {text}
              </span>
              <span className="ac-signal-detail">{where}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
