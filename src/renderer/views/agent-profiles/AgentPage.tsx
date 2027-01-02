// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of an agent in the main area: its mark, name and state, what it runs on, what can be done with it, and the
// tabs registered in agent-tabs.ts.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfile, AgentProfileRow } from '../../../../shared/src/agent-profile';
import { catalogIdOf } from '../../../../shared/src/agent-catalog';
import { CATALOG_WORDS } from '../../../../shared/src/agents-catalog-list';
import { AGENT_LIST_WORDS, agentStateOf } from '../../../../shared/src/agents-roster-list';
import { claudeAccounts, accountLabel } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { showContextMenu } from '../../ui/context-menu';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { Popover } from '../../ui/Popover';
import { ScrollingTabs } from '../../ui/ScrollingTabs';
import { agentActions, isStarting, newSessionWithAgent, startingSessions, startProjects } from './agent-actions';
import { changeAgent, deleteAgent, duplicateAgent, setAgentStatus, showNewAgentMenu } from './agent-changes';
import { AgentMark, CLI_NAMES, CliIcon } from './agent-look';
import { isAgentAwaiting, isAgentBusy, useBusyChanges } from './busy-agents';
import { agentTabs, type AgentTab } from './agent-tabs';
import { openCatalog } from './catalog-actions';
import { CatalogPage } from './CatalogPage';
import { openExportDialog } from './ExportDialog';
import { pickAgent } from './agents-page';
import { useAgentProfile, type LoadedProfile } from './agents-store';
import { agentTabId, agentsData, selectedAgentId } from './agents-view-state';
import { LookPicker } from './LookPicker';
import { REPOSITORY_WORDS } from './repository-words';
import { openRepositoryShare } from './RepositoryShareDialog';
import { whyNotStartable } from './startable';

interface HeaderProps {
  agent: AgentProfile;
  row: AgentProfileRow | undefined;
}

/** The mark, which opens the choice of its icon and color. */
function MarkButton({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const [anchor, setAnchor] = useState<Element | null>(null);
  return (
    <>
      <button type="button" className="agp-mark-btn" title="Icon and color" aria-label="Icon and color" aria-expanded={!!anchor} onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <AgentMark icon={agent.icon} color={agent.color} size={44} />
      </button>
      {anchor ? (
        <Popover anchor={anchor} className="agp-popover" onClose={() => setAnchor(null)} closeOnEscape>
          <LookPicker icon={agent.icon} color={agent.color} onPick={(change) => void changeAgent(agent.id, change)} />
        </Popover>
      ) : null}
    </>
  );
}

function Chips({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  useValue(claudeAccounts);
  const runsWith = [CLI_NAMES[agent.cli], agent.model || 'default model', agent.effort].filter(Boolean).join(' · ');
  const account = agent.claudeConfigDir ? accountLabel(agent.claudeConfigDir) : 'Automatic account';
  const login = agent.cli === 'claude' ? account : `${CLI_NAMES[agent.cli]} login`;
  return (
    <div className="ws-chips">
      <span className="ws-chip">
        <CliIcon cli={agent.cli} /> {runsWith}
      </span>
      <button type="button" className="ws-chip agp-chip-btn" title="Account" onClick={() => void pickAgent(agent.id, 'settings')}>
        {login}
      </button>
    </div>
  );
}

function showAgentMenu(agent: AgentProfile, anchor: HTMLElement): void {
  const isArchived = agent.status === 'archived';
  showContextMenu(
    [
      { label: 'Duplicate', icon: PICONS.file(13), onClick: () => void duplicateAgent(agent.id) },
      { label: 'Export…', icon: PICONS.folder(13), onClick: () => openExportDialog(agent) },
      { label: REPOSITORY_WORDS.share, icon: PICONS.branch(13), onClick: () => openRepositoryShare({ what: 'agent', id: agent.id, name: agent.name }, { opener: anchor }) },
      { label: isArchived ? 'Unarchive' : 'Archive', icon: PICONS.archive(13), onClick: () => void setAgentStatus(agent.id, isArchived ? 'active' : 'archived') },
      { sep: true },
      { label: 'Delete…', icon: PICONS.trash(13), danger: true, onClick: () => void deleteAgent(agent) },
    ],
    { anchor },
  );
}

/** The registered buttons, New session and the menu. */
function Actions({ agent }: Readonly<{ agent: AgentProfile }>): ReactElement {
  const actions = useValue(agentActions);
  const reason = whyNotStartable(agent);
  const busy = isStarting(useValue(startingSessions), agent.id);
  return (
    <div className="ws-actions">
      {actions.map((action) => (
        <button key={action.id} type="button" className="ws-btn" data-agent-action={action.id} disabled={!!reason} title={reason || undefined} onClick={(event) => action.run(agent, event.currentTarget)}>
          <Icon svg={action.icon} /> {action.label}
        </button>
      ))}
      <button type="button" className="ws-btn ws-btn--primary agp-new-session" disabled={!!reason || busy} title={reason || undefined} onClick={(event) => newSessionWithAgent(agent, event.currentTarget)}>
        <Icon svg={PICONS.plus(12)} /> New session
        {startProjects().length > 1 ? <Icon svg={PICONS.chevronDown(11)} /> : null}
      </button>
      <button type="button" className="ws-btn ws-btn--icon agp-more" title="More" aria-label="More" aria-haspopup="menu" onClick={(event) => showAgentMenu(agent, event.currentTarget)}>
        <Icon svg={PICONS.dots(14)} />
      </button>
    </div>
  );
}

function TabBar({ tabs, current, row, onPick }: Readonly<{ tabs: readonly AgentTab[]; current: string; row: AgentProfileRow | undefined; onPick: (id: string) => void }>): ReactElement {
  return (
    <ScrollingTabs className="ws-tabs" role="tablist" activeSelector=".ws-tab.active">
      {tabs.map((tab) => {
        const figure = row ? (tab.figure?.(row) ?? 0) : 0;
        return (
          <button key={tab.id} type="button" role="tab" aria-selected={tab.id === current} className={`ws-tab${tab.id === current ? ' active' : ''}`} data-agent-tab={tab.id} onClick={() => onPick(tab.id)}>
            {tab.label}
            {figure ? <span className="ws-tab-meta">{figure}</span> : null}
          </button>
        );
      })}
    </ScrollingTabs>
  );
}

function Header({ agent, row }: Readonly<HeaderProps>): ReactElement {
  useBusyChanges();
  const state = agentStateOf(agent, row, isAgentBusy(agent.id), isAgentAwaiting(agent.id));
  return (
    <div className="ws-title-row">
      <MarkButton agent={agent} />
      <div className="ws-title-text">
        <div className="ws-title-line">
          <span className="ws-title" title={agent.name}>
            {agent.name}
          </span>
          <span className={['ws-chip ws-chip--status', state.tone].filter(Boolean).join(' ')}>{state.text}</span>
        </div>
        <Chips agent={agent} />
      </div>
      <Actions agent={agent} />
    </div>
  );
}

function Loaded({ agent, reload }: Readonly<{ agent: AgentProfile; reload: LoadedProfile['reload'] }>): ReactElement {
  const row = useValue(agentsData).rows.find((one) => one.id === agent.id);
  const tabs = useValue(agentTabs);
  const picked = useValue(agentTabId);
  const tab = tabs.find((one) => one.id === picked) ?? tabs[0];
  return (
    <>
      <div className="ws-header">
        <Header agent={agent} row={row} />
        <TabBar tabs={tabs} current={tab?.id ?? ''} row={row} onPick={(id) => void pickAgent(agent.id, id)} />
      </div>
      <div className={`agp-body agp-body--${tab?.id ?? ''}`} role="tabpanel">
        {tab ? <tab.View key={agent.id} profile={agent} row={row} reload={reload} /> : null}
      </div>
    </>
  );
}

function Picked({ id }: Readonly<{ id: string }>): ReactElement {
  const { profile, error, reload } = useAgentProfile(id);
  if (error) {
    return (
      <div className="plans-empty" role="alert">
        {error}
        <button type="button" className="ws-btn ws-btn--sm agp-retry" onClick={reload}>
          Retry
        </button>
      </div>
    );
  }
  if (!profile) return <div className="plans-empty">Loading…</div>;
  return <Loaded agent={profile} reload={reload} />;
}

/** With no agent to show: what an agent is, and how to make one. */
function NoAgent(): ReactElement {
  const { status, error, rows } = useValue(agentsData);
  if (status === 'loading') return <div className="plans-empty">{AGENT_LIST_WORDS.loading}</div>;
  if (status === 'error') {
    return (
      <div className="plans-empty" role="alert">
        {AGENT_LIST_WORDS.unread} {error}
      </div>
    );
  }
  if (rows.length) return <div className="plans-empty">Pick an agent from the list.</div>;
  return (
    <div className="agp-first">
      <h2>{AGENT_LIST_WORDS.first}</h2>
      <p>{AGENT_LIST_WORDS.firstText}</p>
      <button type="button" className="ws-btn ws-btn--primary" aria-haspopup="menu" onClick={(event) => void showNewAgentMenu(event.currentTarget)}>
        <Icon svg={PICONS.plus(12)} /> New agent
      </button>{' '}
      <button type="button" className="ws-btn agp-browse" onClick={openCatalog}>
        {CATALOG_WORDS.browse}
      </button>
    </div>
  );
}

export function AgentPage(): ReactElement {
  const selected = useValue(selectedAgentId);
  if (!selected) return <NoAgent />;
  const catalogId = catalogIdOf(selected);
  if (catalogId === null) return <Picked id={selected} />;
  // With no id it is the catalog itself that was asked for.
  return catalogId ? <CatalogPage id={catalogId} /> : <NoAgent />;
}
