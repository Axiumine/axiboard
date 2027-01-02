// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents in Settings › Agents & Squads: every one of the catalog and of the user's, with whether sessions can call
// it, its name, what it is for and its instructions. One of the catalog becomes the user's when something of it is
// saved, never before.
import * as React from 'react';
import { catalogRef } from '../../../../shared/src/agent-catalog';
import { AGENT_INSTRUCTIONS_MAX, AGENT_NAME_MAX, AGENT_ROLE_MAX, type AgentDraft } from '../../../../shared/src/agent-profile';
import { AGENTS_SHOWN, SQUADS_WORDS, listedAgents, restoreAgentQuestion, type ListedAgent } from '../../../../shared/src/agents-squads-text';
import { textIn } from '../../../common/unknown-values';
import { useValue } from '../../state/useStore';
import { showContextMenu } from '../../ui/context-menu';
import { FormDialog } from '../../ui/FormDialog';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { openInBody } from '../dialogs/open-in-body';
import { AgentMark } from '../agent-profiles/agent-look';
import { openAgentPage } from '../agent-profiles/agents-page';
import { agentsData } from '../agent-profiles/agents-view-state';
import { NO_CATALOG, agentCatalog } from '../agent-profiles/catalog-state';
import { changing } from '../agent-profiles/changing';
import { REPOSITORY_WORDS } from '../agent-profiles/repository-words';
import { openRepositoryShare } from '../agent-profiles/RepositoryShareDialog';
import { Toggle } from '../agent-profiles/settings-fields';
import { isAgreed } from '../agent-profiles/squad-actions';
import { changedAgents, loadChangedAgents } from './agents-changed';
import { TemplateEditor } from './TemplateEditor';

function answered<T extends object>(answer: T | { error: string }): T {
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}

/** Throws, with main's words, when it is refused. */
async function saveListed({ row, agent }: ListedAgent, change: AgentDraft): Promise<void> {
  const id = row?.id ?? answered(await window.api.adoptCatalogAgent(String(agent?.id))).id;
  answered(await window.api.updateAgentProfile(id, change));
}

/** Its instructions now, and those of the catalog when it is of it. */
async function readTexts({ row, agent }: ListedAgent): Promise<{ text: string; usual: string }> {
  const shipped = agent && answered(await window.api.getCatalogAgent(agent.id)).instructions;
  const own = row && (await window.api.getAgentProfile(row.id))?.instructions;
  const text = own ?? shipped ?? '';
  return { text, usual: shipped ?? text };
}

function WordsDialog({ one, onClose }: Readonly<{ one: ListedAgent; onClose: () => void }>): React.ReactElement {
  const [name, setName] = React.useState(one.name);
  const [role, setRole] = React.useState(one.role);
  const save = async (): Promise<void> => {
    await saveListed(one, { name, role });
    onClose();
  };
  return (
    <FormDialog title={one.name} primaryLabel="Save" className="agp-package agp-form" onSubmit={save} onCancel={onClose}>
      <label className="gg-field">
        <span className="gg-field-label">{SQUADS_WORDS.name}</span>
        <input className="gg-field-input" maxLength={AGENT_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label className="gg-field">
        <span className="gg-field-label">{SQUADS_WORDS.purpose}</span>
        <input className="gg-field-input" maxLength={AGENT_ROLE_MAX} value={role} onChange={(event) => setRole(event.target.value)} />
      </label>
    </FormDialog>
  );
}

const openWords = (one: ListedAgent): (() => void) => openInBody((close) => <WordsDialog one={one} onClose={close} />, { holdsFocus: true });

async function openInstructions(one: ListedAgent): Promise<void> {
  const read = await changing(() => readTexts(one));
  if (!read) return;
  const { text, usual } = read;
  const save = (written: string | null): Promise<string | null> =>
    saveListed(one, { instructions: written ?? usual }).then(
      () => null,
      (error: unknown) => textIn(error),
    );
  openInBody((close) => (
    <TemplateEditor title={`Instruction text of ${one.name}`} text={text} usual={usual} max={AGENT_INSTRUCTIONS_MAX} save={save} onClose={close}>
      <div>New sessions are told this text. Its earlier versions are on its page, under Instructions.</div>
    </TemplateEditor>
  ));
}

function showAgentMenu(one: ListedAgent, anchor: HTMLElement): void {
  const { row, agent, name, isChanged } = one;
  const restore = isChanged && row && { label: 'Restore…', onClick: () => isAgreed(restoreAgentQuestion(name)) && changing(() => window.api.restoreDefaultAgent(row.id)) };
  // One of the catalog that is nobody's yet is on every computer already.
  const share = row && { label: REPOSITORY_WORDS.share, onClick: () => openRepositoryShare({ what: 'agent', id: row.id, name }, { opener: anchor }) };
  const items = [{ label: 'Name and description…', onClick: () => openWords(one) }, { label: 'Instructions…', onClick: () => openInstructions(one) }, { label: 'Open its page', hint: 'Memory, skills and permissions', onClick: () => openAgentPage(row?.id ?? catalogRef(String(agent?.id))) }, share, restore];
  showContextMenu(items, { anchor });
}

function markOf({ agent, isChanged }: ListedAgent): string {
  if (!agent) return 'Yours';
  return isChanged ? 'Changed' : '';
}

function Agent({ one }: Readonly<{ one: ListedAgent }>): React.ReactElement {
  const mark = markOf(one);
  return (
    <li className="agp-item" data-listed-agent={one.key}>
      <AgentMark icon={one.icon} color={one.color} size={24} />
      <span className="agp-item-text">
        <span className="ws-card-strong">
          {one.name} {mark ? <span className="ws-chip">{mark}</span> : null}
        </span>
        <span className="agp-dim">{one.role}</span>
      </span>
      <Toggle label={`${SQUADS_WORDS.callable}: ${one.name}`} isOn={one.row?.callable ?? true} onSave={(callable) => void changing(() => saveListed(one, { callable }).then(() => ({})))} />
      <button type="button" className="settings-check-updates-btn" aria-haspopup="menu" aria-label={`More for ${one.name}`} onClick={(event) => showAgentMenu(one, event.currentTarget)}>
        <Icon svg={PICONS.dots(13)} />
      </button>
    </li>
  );
}

function AreaSelect({ area, onPick }: Readonly<{ area: string; onPick: (area: string) => void }>): React.ReactElement {
  const { areas } = useValue(agentCatalog) ?? NO_CATALOG;
  return (
    <select className="settings-select" aria-label="Which agents" value={area} onChange={(event) => onPick(event.target.value)}>
      {[...AGENTS_SHOWN, ...areas].map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

export function AgentsListSection(): React.ReactElement {
  const { rows } = useValue(agentsData);
  const catalog = useValue(agentCatalog) ?? NO_CATALOG;
  const changed = useValue(changedAgents);
  const [query, setQuery] = React.useState('');
  const [area, setArea] = React.useState('');
  React.useEffect(() => {
    void loadChangedAgents();
  }, [rows]);
  const listed = listedAgents({ catalog, rows }, { query, area, changed });
  return (
    <div className="settings-section" id="sv-squads-agents">
      <div className="settings-section-title">{SQUADS_WORDS.agents}</div>
      <div className="settings-description">{`The switch says whether sessions can call an agent. ${listed.length} shown.`}</div>
      <div className="agp-settings-bar">
        <input type="search" className="settings-input" aria-label="Search agents" placeholder="Search agents" value={query} onChange={(event) => setQuery(event.target.value)} />
        <AreaSelect area={area} onPick={setArea} />
      </div>
      {listed.length ? (
        <ul className="agp-settings-list">
          {listed.map((one) => (
            <Agent key={one.key} one={one} />
          ))}
        </ul>
      ) : (
        <div className="settings-description">{SQUADS_WORDS.noAgent}</div>
      )}
    </div>
  );
}
