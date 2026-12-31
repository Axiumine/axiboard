// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import…: the skills found on this computer and in a project, with what was noticed in each, to copy into an agent.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentImportableSkill } from '../../../../shared/src/agent-knowledge';
import { foundFilesText, SKILL_WORDS } from '../../../../shared/src/agents-knowledge-skills';
import { startProjects } from './agent-actions';
import { changing } from './agent-changes';
import { useAgentData } from './agent-knowledge-data';
import { ReadState } from './agent-knowledge-state';
import { Warnings } from './SkillsTab-warnings';
import { useOneAtATime } from './useOneAtATime';

const NONE: AgentImportableSkill[] = [];

function Found({ skill, isPicked, onPick }: Readonly<{ skill: AgentImportableSkill; isPicked: boolean; onPick: () => void }>): ReactElement {
  const beside = foundFilesText(skill);
  return (
    <label className="agp-item agp-found">
      <input type="checkbox" checked={isPicked} onChange={onPick} />
      <span className="agp-item-text">
        <Warnings warnings={skill.warnings} />
        <span className="ws-card-strong agp-mono">{skill.name}</span>
        <span>{skill.description}</span>
        <span className="agp-dim">
          {skill.source} · {skill.path}
        </span>
        {beside ? <span className="agp-dim">{beside}</span> : null}
      </span>
    </label>
  );
}

interface Props {
  agentId: string;
  onClose: () => void;
  onImported: () => void;
}

export function SkillImport({ agentId, onClose, onImported }: Readonly<Props>): ReactElement {
  const [projectId, setProjectId] = useState('');
  const [picked, setPicked] = useState<readonly string[]>([]);
  const read = useAgentData<AgentImportableSkill[]>(`importable:${projectId}`, () => window.api.getImportableSkills(projectId || null), NONE);
  const paths = picked.filter((path) => read.data.some((skill) => skill.path === path));
  const toggle = (path: string): void => setPicked((now) => (now.includes(path) ? now.filter((one) => one !== path) : [...now, path]));
  const [isBusy, once] = useOneAtATime();
  const run = async (): Promise<void> => {
    if (!(await changing(() => window.api.importAgentSkills(agentId, paths)))) return;
    onImported();
    onClose();
  };
  return (
    <section className="ws-card" aria-label="Import skills">
      <div className="ws-card-h">
        <span className="ws-card-title">Import skills</span>
        <select className="settings-select" aria-label="Look in the project" value={projectId} onChange={(event) => setProjectId(event.target.value)}>
          <option value="">{SKILL_WORDS.own}</option>
          {startProjects().map((project) => (
            <option key={project.id} value={project.id}>
              Yours and {project.name}
            </option>
          ))}
        </select>
      </div>
      <ReadState read={read}>
        {read.data.length ? null : <div className="ws-card-text">{SKILL_WORDS.noneFound}</div>}
        {read.data.map((skill) => (
          <Found key={skill.path} skill={skill} isPicked={picked.includes(skill.path)} onPick={() => toggle(skill.path)} />
        ))}
      </ReadState>
      <div className="ws-card-text agp-dim">{SKILL_WORDS.importNote}</div>
      <div className="ws-card-row agp-buttons">
        <button type="button" className="ws-btn ws-btn--sm" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-import" disabled={isBusy || !paths.length} onClick={() => void once(run)}>
          Import {paths.length || ''}
        </button>
      </div>
    </section>
  );
}
