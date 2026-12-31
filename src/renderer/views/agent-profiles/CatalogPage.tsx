// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent of the catalog, before it is anybody's: what it is for, the skills it comes with and where each
// was taken from, its instructions, and what can be done with it.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { CatalogAgent, CatalogSkill } from '../../../../shared/src/agent-catalog';
import { CATALOG_WORDS, originText } from '../../../../shared/src/agents-catalog-list';
import { textIn } from '../../../common/unknown-values';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { agentActions, startProjects } from './agent-actions';
import { AgentMark } from './agent-look';
import { agentCatalog } from './catalog-state';
import { customizeFromCatalog, newSessionFromCatalog, withCatalogAgent } from './catalog-actions';
import { SkillFiles } from './SkillFiles';

interface Read {
  id: string;
  agent: CatalogAgent | null;
  error: string;
}

async function readAgent(id: string): Promise<Read> {
  try {
    const agent = await window.api.getCatalogAgent(id);
    return 'error' in agent ? { id, agent: null, error: agent.error } : { id, agent, error: '' };
  } catch (error) {
    return { id, agent: null, error: textIn(error) };
  }
}

function useCatalogAgent(id: string): Read {
  const [read, setRead] = useState<Read>({ id, agent: null, error: '' });
  useEffect(() => {
    let isCurrent = true;
    void readAgent(id).then((next) => {
      if (isCurrent) setRead(next);
    });
    return () => {
      isCurrent = false;
    };
  }, [id]);
  // What was read of the one picked before is not this one's.
  return read.id === id ? read : { id, agent: null, error: '' };
}

function Actions({ agent }: Readonly<{ agent: CatalogAgent }>): ReactElement {
  const actions = useValue(agentActions);
  return (
    <div className="ws-actions">
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className="ws-btn"
          data-agent-action={action.id}
          onClick={({ currentTarget }) => {
            void withCatalogAgent(agent, (profile) => action.run(profile, currentTarget));
          }}
        >
          <Icon svg={action.icon} /> {action.label}
        </button>
      ))}
      <button type="button" className="ws-btn agp-customize" title={CATALOG_WORDS.customizeHint} onClick={() => customizeFromCatalog(agent)}>
        <Icon svg={PICONS.pencil(12)} /> {CATALOG_WORDS.customize}
      </button>
      <button type="button" className="ws-btn ws-btn--primary agp-new-session" onClick={(event) => newSessionFromCatalog(agent, event.currentTarget)}>
        <Icon svg={PICONS.plus(12)} /> New session
        {startProjects().length > 1 ? <Icon svg={PICONS.chevronDown(11)} /> : null}
      </button>
    </div>
  );
}

function Header({ agent }: Readonly<{ agent: CatalogAgent }>): ReactElement {
  const area = useValue(agentCatalog)?.areas.find(({ id }) => id === agent.area)?.name ?? agent.area;
  return (
    <div className="ws-header">
      <div className="ws-title-row">
        <AgentMark icon={agent.icon} color={agent.color} size={44} />
        <div className="ws-title-text">
          <div className="ws-title-line">
            <span className="ws-title" title={agent.name}>
              {agent.name}
            </span>
            <span className="ws-chip ws-chip--status">{CATALOG_WORDS.chip}</span>
          </div>
          <div className="ws-chips">
            <span className="ws-chip">{area}</span>
          </div>
        </div>
        <Actions agent={agent} />
      </div>
    </div>
  );
}

/** A web address is opened outside the app, as every link of a page is. */
function Origin({ source, license }: Readonly<{ source: string; license: string }>): ReactElement {
  const text = originText({ source, license });
  return source ? (
    <a className="agp-dim" href={source} target="_blank" rel="noreferrer">
      {text}
    </a>
  ) : (
    <span className="agp-dim">{text}</span>
  );
}

/** Its text and its files are read when they are opened. */
function Skill({ skill }: Readonly<{ skill: CatalogSkill }>): ReactElement {
  const [body, setBody] = useState<string | null>(null);
  const open = (isOpen: boolean): void => {
    if (!isOpen || body !== null) return;
    window.api
      .getCatalogSkill(skill.name)
      .then((answer) => setBody('error' in answer ? answer.error : answer.body))
      .catch((error: unknown) => setBody(textIn(error)));
  };
  return (
    <div className="agp-item" data-skill={skill.name}>
      <div className="agp-item-text">
        <p className="agp-mono">{skill.name}</p>
        <span>{skill.description}</span>
        <Origin source={skill.source} license={skill.license} />
        <details className="agp-package-file" onToggle={(event) => open(event.currentTarget.open)}>
          <summary className="agp-dim">SKILL.md</summary>
          <pre className="agp-package-text">{body ?? 'Reading…'}</pre>
        </details>
        <SkillFiles files={skill.files} read={(path) => window.api.getCatalogSkillFile(skill.name, path)} />
      </div>
    </div>
  );
}

function Loaded({ agent }: Readonly<{ agent: CatalogAgent }>): ReactElement {
  return (
    <>
      <Header agent={agent} />
      <div className="agp-body agp-body--catalog">
        <p className="agp-catalog-role">{agent.role}</p>
        <p className="agp-dim">{CATALOG_WORDS.about}</p>
        <section className="ws-card">
          <div className="ws-card-h">
            <span className="ws-card-title">{CATALOG_WORDS.skills}</span>
          </div>
          {agent.skillDetails.length ? agent.skillDetails.map((skill) => <Skill key={skill.name} skill={skill} />) : <div className="ws-card-text agp-dim">{CATALOG_WORDS.noSkills}</div>}
        </section>
        <section className="ws-card">
          <div className="ws-card-h">
            <span className="ws-card-title">{CATALOG_WORDS.instructions}</span>
            <span className="ws-card-meta">
              {CATALOG_WORDS.origin}: <Origin source={agent.source} license={agent.license} />
            </span>
          </div>
          <pre className="agp-catalog-text">{agent.instructions}</pre>
        </section>
      </div>
    </>
  );
}

export function CatalogPage({ id }: Readonly<{ id: string }>): ReactElement {
  const { agent, error } = useCatalogAgent(id);
  if (error) {
    return (
      <div className="plans-empty" role="alert">
        {error}
      </div>
    );
  }
  return agent ? <Loaded agent={agent} /> : <div className="plans-empty">Loading…</div>;
}
