// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session of an agent is told in a project (getAgentContext): the card of the Overview, with how much each
// part weighs, and the panel beside the instructions with the exact text.
import { useEffect, useState, type ReactElement } from 'react';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { CLI_GUIDES, contextParts } from '../../../../shared/src/agents-words-context';
import { messageOf } from '../../../common/unknown-values';
import { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { startProjects } from './agent-actions';
import { CLI_NAMES } from './agent-look';
import { agentsData } from './agents-view-state';
import { pickAgent } from './agents-page';

/** The agent whose exact text is beside its instructions; null for none. */
export const exactTextOf = new ObservableValue<string | null>(null);

/** The project the text is read for, the same in the card and the panel; '' for none. */
const contextProject = new ObservableValue('');

interface Context {
  text: string;
  error: string;
}

/** Read again when the project changes and when the agent, its memory or its skills do. */
function useContext(agentId: string, projectId: string): Context {
  const { rows } = useValue(agentsData);
  const [context, setContext] = useState<Context>({ text: '', error: '' });
  useEffect(() => {
    let isCurrent = true;
    window.api.getAgentContext(agentId, projectId || null).then(
      (answer) => {
        if (isCurrent) setContext('error' in answer ? { text: '', error: answer.error } : { text: answer.text, error: '' });
      },
      (error: unknown) => {
        if (isCurrent) setContext({ text: '', error: messageOf(error) });
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [agentId, projectId, rows]);
  return context;
}

function ProjectPick(): ReactElement {
  const projectId = useValue(contextProject);
  return (
    <select className="session-filter-select agp-context-project" aria-label="Project" value={projectId} onChange={(event) => contextProject.set(event.target.value)}>
      <option value="">No project</option>
      {startProjects().map((project) => (
        <option key={project.id} value={project.id}>
          {project.name}
        </option>
      ))}
    </select>
  );
}

const count = (characters: number): string => `${characters.toLocaleString('en-US')} characters`;

function Parts({ text }: Readonly<{ text: string }>): ReactElement {
  return (
    <>
      {contextParts(text).map((part) => (
        <div key={part.label} className="agp-part">
          <span>{part.label}</span>
          <span className="agp-dim">{part.characters.toLocaleString('en-US')}</span>
          <span className="agp-bar" aria-hidden="true">
            <i style={{ width: `${Math.round((part.characters / text.length) * 100)}%` }} />
          </span>
        </div>
      ))}
    </>
  );
}

/** The Overview's card. */
export function ReceivesCard({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { text, error } = useContext(agent.id, useValue(contextProject));
  const see = (): void => {
    exactTextOf.set(agent.id);
    void pickAgent(agent.id, 'instructions');
  };
  return (
    <section className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">What this agent receives</span>
        <span className="ws-card-meta">{text ? count(text.length) : ''}</span>
      </div>
      <div className="ws-card-text">{error || `Added to what ${CLI_NAMES[agent.cli]} already reads: ${CLI_GUIDES[agent.cli]} and the project stay as they are.`}</div>
      <Parts text={text} />
      <div className="ws-card-row agp-buttons">
        <ProjectPick />
        <button type="button" className="ws-btn ws-btn--sm agp-see-text" onClick={see}>
          See the exact text
        </button>
      </div>
    </section>
  );
}

/** The panel beside the instructions. */
export function ExactText({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const { text, error } = useContext(agent.id, useValue(contextProject));
  return (
    <aside className="agp-history agp-exact" aria-label="The exact text">
      <div className="agp-editor-bar">
        <span className="agp-editor-title">The exact text</span>
        <ProjectPick />
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => exactTextOf.set(null)}>
          Close
        </button>
      </div>
      <div className="agp-editor-foot agp-dim">{error || `${count(text.length)}, from what is saved.`}</div>
      <Parts text={text} />
      <pre className="agp-version-text agp-exact-text">{text}</pre>
    </aside>
  );
}
