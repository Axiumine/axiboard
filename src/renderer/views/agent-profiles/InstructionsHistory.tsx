// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The versions of an agent's instructions: read one, and put it back.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfile, AgentRevision } from '../../../../shared/src/agent-profile';
import { textIn } from '../../../common/unknown-values';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { sessionAge } from './agent-sessions';
import { dropDraft, drafts } from './instructions-draft';

interface History {
  revisions: readonly AgentRevision[] | null;
  error: string;
}

/** Read again when a new version was saved. */
function useRevisions(id: string, revision: number): History {
  const [history, setHistory] = useState<History>({ revisions: null, error: '' });
  useEffect(() => {
    let isCurrent = true;
    const answer = (next: History): void => {
      if (isCurrent) setHistory(next);
    };
    window.api
      .getAgentRevisions(id)
      .then((revisions) => {
        if (!Array.isArray(revisions)) throw new Error('No answer');
        answer({ revisions, error: '' });
      })
      .catch((error: unknown) => answer({ revisions: null, error: textIn(error) }));
    return () => {
      isCurrent = false;
    };
  }, [id, revision]);
  return history;
}

async function restore(agent: AgentProfile, revision: number): Promise<boolean> {
  if (drafts.get().has(agent.id) && !confirmOnTarget(`Put version ${revision} back and give up the changes you have not saved?`)) return false;
  const restored = await changing(() => window.api.restoreAgentRevision(agent.id, revision));
  if (restored) dropDraft(agent.id);
  return !!restored;
}

interface VersionProps {
  agent: AgentProfile;
  version: AgentRevision;
  isShown: boolean;
  onShow: () => void;
  onRestored: () => void;
}

function Version({ agent, version, isShown, onShow, onRestored }: Readonly<VersionProps>): ReactElement {
  const isCurrent = version.revision === agent.revision;
  return (
    <div className="agp-version" data-revision={version.revision}>
      <button type="button" className="agp-version-name" aria-expanded={isShown} onClick={onShow}>
        Version {version.revision}
        <span className="agp-dim">
          {sessionAge(version.at)}
          {isCurrent ? ' · current' : ''}
        </span>
      </button>
      {isShown ? <pre className="agp-version-text">{version.instructions || 'Empty.'}</pre> : null}
      {isShown && !isCurrent ? (
        <button type="button" className="ws-btn ws-btn--sm agp-restore" onClick={() => void restore(agent, version.revision).then((isRestored) => isRestored && onRestored())}>
          Restore this version
        </button>
      ) : null}
    </div>
  );
}

export function InstructionsHistory({ agent, onRestored }: Readonly<{ agent: AgentProfile; onRestored: () => void }>): ReactElement {
  const { revisions, error } = useRevisions(agent.id, agent.revision);
  const [shown, setShown] = useState<number | null>(null);
  return (
    <div className="agp-history" aria-label="History">
      <div className="agp-editor-bar">
        <span className="agp-editor-title">History</span>
      </div>
      {error ? <div className="pane-empty">{error}</div> : null}
      {!revisions && !error ? <div className="pane-empty">Loading…</div> : null}
      {revisions?.map((version) => (
        <Version key={version.revision} agent={agent} version={version} isShown={shown === version.revision} onShow={() => setShown(shown === version.revision ? null : version.revision)} onRestored={onRestored} />
      ))}
    </div>
  );
}
