// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Squads list of the Agents tab: each squad with what it is for, its members in a drawer, New squad… on it and its
// editor. The rest is in Settings › Agents & Squads.
import type { ReactElement } from 'react';
import type { SquadRow } from '../../../../shared/src/agent-squads';
import { SQUADS_WORDS, memberId, squadLine, squadProblems } from '../../../../shared/src/agents-squads-text';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import type { Drawers } from './drawers';
import { editInSettings, startSquad } from './squad-actions';
import { loadSquads, squadsData } from './squads-store';

function Members({ squad }: Readonly<{ squad: SquadRow }>): ReactElement {
  return (
    <div className="proj-drawer">
      <div className="pane-scroll">
        <div className="pane-sec">
          <span className="pane-sec-title">{squadLine(squad)}</span>
        </div>
        {squadProblems(squad).map((problem) => (
          <div key={problem} className="pane-empty agp-tag-warn">
            {problem}
          </div>
        ))}
        <ol className="agp-squad-members">
          {squad.members.map((member) => (
            <li key={memberId(member)}>
              <span className="ws-card-strong">{member.name}</span>
              <span className="agp-dim">{member.part || member.role}</span>
            </li>
          ))}
        </ol>
        <button type="button" className="pane-more" onClick={() => void editInSettings(squad)}>
          Edit…
        </button>
      </div>
    </div>
  );
}

function Squad({ squad, isOpen, onToggle }: Readonly<{ squad: SquadRow; isOpen: boolean; onToggle: () => void }>): ReactElement {
  const label = `New squad: ${squad.name}`;
  return (
    <>
      <div className={`proj-row agp-row agp-squad-row${isOpen ? ' expanded' : ''}`} data-squad-id={squad.id}>
        <button type="button" className="agp-squad-open" aria-expanded={isOpen} title={squad.purpose} onClick={onToggle}>
          <Icon svg={PICONS.chevronRight(12)} />
          <span className="proj-text">
            <span className="proj-name-line">
              <span className="proj-name">{squad.name}</span>
            </span>
            <span className="proj-sub">{squad.purpose}</span>
          </span>
        </button>
        {squad.problem ? null : (
          <span className="proj-side agp-side">
            <button type="button" className="agp-new" title={label} aria-label={label} onClick={(event) => startSquad(squad, event.currentTarget)}>
              <Icon svg={PICONS.plus(12)} />
            </button>
          </span>
        )}
      </div>
      {isOpen ? <Members squad={squad} /> : null}
    </>
  );
}

export function SquadsList({ squads, drawers, isSearching }: Readonly<{ squads: readonly SquadRow[]; drawers: Drawers; isSearching: boolean }>): ReactElement {
  const { state, error } = useValue(squadsData);
  if (!state) {
    return (
      <div className="plans-empty" role={error ? 'alert' : undefined}>
        {error ? `${SQUADS_WORDS.unread} ${error}` : SQUADS_WORDS.loading}
        {error ? (
          <button type="button" className="ws-btn ws-btn--sm agp-retry" onClick={() => void loadSquads()}>
            Retry
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <>
      {squads.length ? null : <div className="plans-empty">{isSearching ? SQUADS_WORDS.none : SQUADS_WORDS.about}</div>}
      {squads.map((squad) => (
        <Squad key={squad.id} squad={squad} isOpen={drawers.isOpen(squad.id)} onToggle={() => drawers.toggle(squad.id)} />
      ))}
    </>
  );
}
