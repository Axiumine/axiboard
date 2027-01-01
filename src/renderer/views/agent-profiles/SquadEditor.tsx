// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one editor of a squad, new or changed: what it is called and for, who is in it and how they work. Its members are
// the agents of the catalog, those of the user and the other squads, as they are at that moment.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { SQUAD_HOW_MAX, SQUAD_NAME_MAX, SQUAD_PURPOSE_MAX, type SquadRow } from '../../../../shared/src/agent-squads';
import { SQUADS_WORDS, draftOfSquad, fieldsOfDraft, memberGroups, type SquadDraft } from '../../../../shared/src/agents-squads-text';
import { useValue } from '../../state/useStore';
import { FormDialog } from '../../ui/FormDialog';
import { openInBody } from '../dialogs/open-in-body';
import { loadAgents } from './agents-store';
import { agentsData } from './agents-view-state';
import { NO_CATALOG, agentCatalog, loadCatalog } from './catalog-state';
import { SquadMembers } from './SquadEditor-members';
import { loadSquads, squadsData } from './squads-store';

type Change = (change: Partial<SquadDraft>) => void;

function Words({ draft, set }: Readonly<{ draft: SquadDraft; set: Change }>): ReactElement {
  return (
    <>
      <label className="gg-field">
        <span className="gg-field-label">{SQUADS_WORDS.name}</span>
        <input className="gg-field-input" maxLength={SQUAD_NAME_MAX} value={draft.name} onChange={(event) => set({ name: event.target.value })} />
      </label>
      <label className="gg-field">
        <span className="gg-field-label">{`${SQUADS_WORDS.purpose}. ${SQUADS_WORDS.purposeHint}`}</span>
        <input className="gg-field-input" maxLength={SQUAD_PURPOSE_MAX} value={draft.purpose} onChange={(event) => set({ purpose: event.target.value })} />
      </label>
    </>
  );
}

function SquadEditor({ squad, onClose }: Readonly<{ squad: SquadRow | null; onClose: () => void }>): ReactElement {
  const [draft, setDraft] = useState(() => draftOfSquad(squad));
  const { rows } = useValue(agentsData);
  const catalog = useValue(agentCatalog) ?? NO_CATALOG;
  const squads = useValue(squadsData).state?.squads ?? [];
  useEffect(() => {
    void Promise.all([loadAgents(), loadCatalog(), loadSquads()]);
  }, []);
  const set: Change = (change) => setDraft((now) => ({ ...now, ...change }));
  const save = async (): Promise<void> => {
    const answer = await window.api.saveAgentSquad(squad?.id ?? null, fieldsOfDraft(draft));
    if ('error' in answer) throw new Error(answer.error);
    await loadSquads();
    onClose();
  };
  return (
    <FormDialog title={squad ? squad.name : SQUADS_WORDS.create} primaryLabel="Save" className="agp-package agp-form agp-squad-editor" onSubmit={save} onCancel={onClose} modifierEnterOnly>
      <Words draft={draft} set={set} />
      <SquadMembers members={draft.members} groups={memberGroups({ catalog, rows, squads }, squad, draft)} onChange={(members) => set({ members })} />
      <label className="gg-field">
        <span className="gg-field-label">{`${SQUADS_WORDS.how}. ${SQUADS_WORDS.howHint}`}</span>
        <textarea className="gg-field-input agp-squad-how" maxLength={SQUAD_HOW_MAX} value={draft.how} onChange={(event) => set({ how: event.target.value })} />
      </label>
    </FormDialog>
  );
}

/** With null it makes a squad. */
export function openSquadEditor(squad: SquadRow | null): void {
  openInBody((close) => <SquadEditor squad={squad} onClose={close} />, { holdsFocus: true });
}
