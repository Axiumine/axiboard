// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One action in the list: what it asks, where it opens, its shortcut; dragged or moved to sort.
import type { DragEvent, ReactElement } from 'react';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { deleteActionQuestion } from '../../../../shared/src/agents-actions-text';
import { showKeys } from '../../../common/shortcuts/keys';
import { platformIsMac } from '../../terminal/platform';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { runAgentAction } from './ActionsTab-run';

const DRAGGED = 'application/x-agent-action';

interface Props {
  action: AgentAction;
  index: number;
  count: number;
  move: (actionId: string, toIndex: number) => void;
  reload: () => void;
  onEdit: () => void;
}

function Moves({ action, index, count, move }: Readonly<Pick<Props, 'action' | 'index' | 'count' | 'move'>>): ReactElement {
  return (
    <span className="agp-moves">
      <button type="button" className="agp-move agp-move--up" aria-label={`Move ${action.name} up`} title="Move up" disabled={index === 0} onClick={() => move(action.id, index - 1)}>
        <Icon svg={PICONS.chevronDown(11)} />
      </button>
      <button type="button" className="agp-move" aria-label={`Move ${action.name} down`} title="Move down" disabled={index === count - 1} onClick={() => move(action.id, index + 1)}>
        <Icon svg={PICONS.chevronDown(11)} />
      </button>
    </span>
  );
}

function dragOf({ action, index, move }: Readonly<Pick<Props, 'action' | 'index' | 'move'>>) {
  return {
    draggable: true,
    onDragStart: (event: DragEvent) => event.dataTransfer.setData(DRAGGED, action.id),
    onDragOver: (event: DragEvent) => {
      if (event.dataTransfer.types.includes(DRAGGED)) event.preventDefault();
    },
    onDrop: (event: DragEvent) => {
      const id = event.dataTransfer.getData(DRAGGED);
      if (!id || id === action.id) return;
      event.preventDefault();
      move(id, index);
    },
  };
}

export function ActionRow({ action, index, count, move, reload, onEdit }: Readonly<Props>): ReactElement {
  const remove = (): void => {
    if (!confirmOnTarget(deleteActionQuestion(action.name))) return;
    void changing(() => window.api.removeAgentAction(action.id)).then(reload);
  };
  return (
    <div className="agp-item" data-action-id={action.id} {...dragOf({ action, index, move })}>
      <Moves action={action} index={index} count={count} move={move} />
      <div className="agp-item-text">
        <p>{action.name}</p>
        <span className="agp-dim agp-prompt">{action.prompt}</span>
      </div>
      <span className="ws-chip">{action.opens === 'ask' ? 'Ask' : 'New session'}</span>
      {action.shortcut ? <kbd className="shortcut-keys">{showKeys(action.shortcut, platformIsMac())}</kbd> : null}
      <button type="button" className="ws-btn ws-btn--sm agp-run" onClick={(event) => runAgentAction(action, { anchor: event.currentTarget })}>
        Run
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-edit" aria-label={`Edit ${action.name}`} title="Edit" onClick={onEdit}>
        <Icon svg={PICONS.pencil(12)} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon agp-delete" aria-label={`Delete ${action.name}`} title="Delete" onClick={remove}>
        <Icon svg={PICONS.trash(12)} />
      </button>
    </div>
  );
}
