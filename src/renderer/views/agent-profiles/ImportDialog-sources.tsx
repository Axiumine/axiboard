// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where an import comes from: an exported folder, a subagent's file, or one of the subagents of a project's folders.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { PACKAGE_WORDS } from '../../../../shared/src/agents-learn-package';
import type { AgentImportableSubagent, AgentImportPreview } from '../../../common/ipc/agents-package-api';
import { textIn } from '../../../common/unknown-values';
import { startProjects } from './agent-actions';
import { useAgentData } from './agent-knowledge-data';
import { ReadState } from './agent-knowledge-state';

type Answer = AgentImportPreview | { canceled: true } | { error: string };

const NONE: AgentImportableSubagent[] = [];

function Subagents({ projectId, onPick }: Readonly<{ projectId: string; onPick: (path: string) => void }>): ReactElement {
  const read = useAgentData<AgentImportableSubagent[]>(`subagents:${projectId}`, () => window.api.getImportableSubagents(projectId), NONE);
  return (
    <ReadState read={read}>
      {read.data.length ? null : <div className="agp-dim">{PACKAGE_WORDS.noSubagent}</div>}
      {read.data.map((one) => (
        <button key={one.path} type="button" className="agp-item agp-package-subagent" title={one.path} onClick={() => onPick(one.path)}>
          <span className="agp-item-text">
            <span className="ws-card-strong agp-mono">{one.name}</span>
            <span>{one.description}</span>
            <span className="agp-dim">{one.source}</span>
          </span>
        </button>
      ))}
    </ReadState>
  );
}

export function ImportSources({ onRead }: Readonly<{ onRead: (preview: AgentImportPreview) => void }>): ReactElement {
  const [projectId, setProjectId] = useState('');
  const [error, setError] = useState('');
  const take = async (run: () => Promise<Answer>): Promise<void> => {
    setError('');
    try {
      const answer = await run();
      if ('error' in answer) setError(answer.error);
      else if (!('canceled' in answer)) onRead(answer);
    } catch (failed) {
      setError(textIn(failed));
    }
  };
  return (
    <>
      <div className="agp-buttons">
        <button type="button" className="ws-btn agp-package-folder" onClick={() => void take(() => window.api.pickAgentImport('folder'))}>
          {PACKAGE_WORDS.chooseFolder}
        </button>
        <button type="button" className="ws-btn agp-package-subagent-file" onClick={() => void take(() => window.api.pickAgentImport('file'))}>
          {PACKAGE_WORDS.chooseFile}
        </button>
      </div>
      <select className="settings-select" aria-label="Subagents of the project" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
        <option value="">{PACKAGE_WORDS.ofProject}</option>
        {startProjects().map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      {projectId ? <Subagents projectId={projectId} onPick={(path) => void take(() => window.api.readImportableSubagent(path))} /> : null}
      {error ? <div role="alert">{error}</div> : null}
    </>
  );
}
