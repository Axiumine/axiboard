// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads: the squads, the agents, those that the repositories share, and the JSON files of both. The
// squads and the agents of Axiboard are read from the app and only what the user changes is kept, so each can go back to
// what it was. The main process has it all (src/main/agents/squads-ipc.ts); an agent's memory, skills and permissions are
// on its page.
import * as React from 'react';
import type { SquadRow } from '../../../../shared/src/agent-squads';
import { SQUADS_WORDS, matchingSquads, squadLine, squadMark, squadProblems } from '../../../../shared/src/agents-squads-text';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { useAgentsSync } from '../agent-profiles/agents-store';
import { loadCatalog } from '../agent-profiles/catalog-state';
import { showSquadMenu } from '../agent-profiles/squad-actions';
import { openSquadEditor } from '../agent-profiles/SquadEditor';
import { squadsData, useSquadsSync } from '../agent-profiles/squads-store';
import { AgentsFilesSection } from './AgentsFilesSection';
import { AgentsListSection } from './AgentsListSection';
import { AgentsRepositoriesSection } from './AgentsRepositoriesSection';

function Squad({ squad }: Readonly<{ squad: SquadRow }>): React.ReactElement {
  return (
    <div className="settings-field" data-squad-id={squad.id}>
      <div className="settings-field-info">
        <span className="settings-label">
          {squad.name} <span className="ws-chip">{squadMark(squad.origin)}</span>
        </span>
        <div className="settings-description">
          {squad.purpose}
          <br />
          {`@${squad.id} · ${squadLine(squad)}`}
        </div>
        {squadProblems(squad).map((problem) => (
          <div key={problem} className="agp-tag-warn">
            {problem}
          </div>
        ))}
      </div>
      <div className="settings-field-control pi-template-actions">
        <button
          type="button"
          className="settings-check-updates-btn"
          aria-label={`Edit ${squad.name}`}
          onClick={() => {
            openSquadEditor(squad);
          }}
        >
          Edit…
        </button>
        <button
          type="button"
          className="settings-check-updates-btn"
          aria-haspopup="menu"
          aria-label={`More for ${squad.name}`}
          onClick={(event) => {
            showSquadMenu(squad, event.currentTarget);
          }}
        >
          <Icon svg={PICONS.dots(13)} />
        </button>
      </div>
    </div>
  );
}

function SquadsSection(): React.ReactElement {
  const { state, error } = useValue(squadsData);
  const [query, setQuery] = React.useState('');
  const squads = matchingSquads(state?.squads ?? [], query);
  return (
    <div className="settings-section" id="sv-squads">
      <div className="settings-section-title">{SQUADS_WORDS.squads}</div>
      <div className="settings-description">{SQUADS_WORDS.about}</div>
      <div className="agp-settings-bar">
        <input
          type="search"
          className="settings-input"
          aria-label="Search squads"
          placeholder="Search squads"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
          }}
        />
        <button
          type="button"
          className="settings-check-updates-btn"
          disabled={!state}
          onClick={() => {
            openSquadEditor(null);
          }}
        >
          {`${SQUADS_WORDS.create}…`}
        </button>
      </div>
      {error ? (
        <div className="settings-notice" role="alert">
          {`${SQUADS_WORDS.unread} ${error}`}
        </div>
      ) : null}
      {squads.map((squad) => (
        <Squad key={squad.id} squad={squad} />
      ))}
      {state && !squads.length ? <div className="settings-description">{SQUADS_WORDS.none}</div> : null}
    </div>
  );
}

export function AgentsSquadsSection(): React.ReactElement {
  useSquadsSync();
  useAgentsSync();
  React.useEffect(() => {
    void loadCatalog();
  }, []);
  return (
    <>
      <SquadsSection />
      <AgentsListSection />
      <AgentsRepositoriesSection />
      <AgentsFilesSection />
    </>
  );
}
