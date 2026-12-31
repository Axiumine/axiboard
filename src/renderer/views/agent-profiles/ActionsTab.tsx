// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab: prompts with a name and a place to run, sorted as the user wants them.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { changing } from './agent-changes';
import { useAgentActions } from './agent-knowledge-reads';
import { ReadState } from './agent-knowledge-state';
import type { AgentTabProps } from './agent-tabs';
import { ActionEditor, BLANK_ACTION, type ActionFields } from './ActionsTab-editor';
import { ActionRow } from './ActionsTab-row';
import { loadAllActions } from './actions-store';
import { leaveEditors } from './unsaved-editors';

interface ListProps {
  actions: readonly AgentAction[];
  reload: () => void;
  onEdit: (fields: ActionFields) => void;
}

function List({ actions, reload, onEdit }: Readonly<ListProps>): ReactElement {
  const move = (actionId: string, toIndex: number): void => {
    void changing(() => window.api.moveAgentAction(actionId, toIndex)).then(reload);
  };
  return (
    <section className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Actions</span>
        <span className="ws-card-meta">{actions.length}</span>
      </div>
      {actions.length ? null : <div className="ws-card-text">No action yet. New action makes something you ask often one click.</div>}
      {actions.map((action, index) => (
        <ActionRow key={action.id} action={action} index={index} count={actions.length} move={move} reload={reload} onEdit={() => onEdit({ id: action.id, name: action.name, prompt: action.prompt, opens: action.opens, shortcut: action.shortcut })} />
      ))}
    </section>
  );
}

export function ActionsTab({ profile }: Readonly<AgentTabProps>): ReactElement {
  const read = useAgentActions(profile.id);
  const [editing, setEditing] = useState<ActionFields | null>(null);
  const edit = (fields: ActionFields): void => {
    if (leaveEditors()) setEditing(fields);
  };
  const reload = (): void => {
    read.reload();
    // The palette and the shortcuts follow too.
    void loadAllActions();
  };
  const save = async (fields: ActionFields): Promise<boolean> => {
    const saved = await changing(() => window.api.saveAgentAction(profile.id, fields));
    if (saved) reload();
    return !!saved;
  };
  return (
    <ReadState read={read}>
      <div className="agp-page">
        <div className="agp-toolbar">
          <span className="agp-dim">A prompt with a name and a place to run: from this page, a shortcut or the palette.</span>
          <span className="ws-flex" />
          <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-new-action" onClick={() => edit(BLANK_ACTION)}>
            <Icon svg={PICONS.plus(11)} /> New action
          </button>
        </div>
        {editing ? <ActionEditor key={editing.id ?? ''} start={editing} onSave={save} onClose={() => setEditing(null)} /> : null}
        <List actions={read.data} reload={reload} onEdit={edit} />
      </div>
    </ReadState>
  );
}
