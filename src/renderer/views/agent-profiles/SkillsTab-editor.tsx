// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name, the description and the text of a skill, new or changed.
import { useState } from 'react';
import type { KeyboardEvent, ReactElement } from 'react';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX, type AgentSkillDraft } from '../../../../shared/src/agent-knowledge';
import { confirmOnTarget } from '../../ui/overlay-target';
import { SKILL_WORDS, skillProblem } from '../../../../shared/src/agents-knowledge-skills';
import { useUnsaved } from './unsaved-editors';

interface Props {
  start: AgentSkillDraft;
  /** The names of the other skills. */
  taken: readonly string[];
  /** false when main refused it: the fields stay. */
  onSave: (draft: AgentSkillDraft) => Promise<boolean>;
  onClose: () => void;
}

type Change = (change: Partial<AgentSkillDraft>) => void;

function Fields({ draft, set }: Readonly<{ draft: AgentSkillDraft; set: Change }>): ReactElement {
  return (
    <>
      <input className="settings-input" aria-label="Name" placeholder={SKILL_WORDS.namePlaceholder} autoFocus maxLength={AGENT_SKILL_NAME_MAX} value={draft.name} onChange={(event) => set({ name: event.target.value })} />
      <input className="settings-input" aria-label="Description" placeholder={SKILL_WORDS.descriptionPlaceholder} maxLength={AGENT_SKILL_DESCRIPTION_MAX} value={draft.description} onChange={(event) => set({ description: event.target.value })} />
      <textarea className="settings-input agp-area agp-area--body" aria-label="Skill text" spellCheck={false} maxLength={AGENT_SKILL_BODY_MAX} placeholder={SKILL_WORDS.bodyPlaceholder} value={draft.body} onChange={(event) => set({ body: event.target.value })} />
    </>
  );
}

function useSkillForm({ start, taken, onSave, onClose }: Readonly<Props>) {
  const [draft, setDraft] = useState(start);
  const [isSaving, setSaving] = useState(false);
  const isDirty = draft.name !== start.name || draft.description !== start.description || draft.body !== start.body;
  const problem = skillProblem(draft, taken);
  useUnsaved(isDirty);
  const set: Change = (change) => setDraft((now) => ({ ...now, ...change }));
  const save = (): void => {
    if (problem || isSaving) return;
    setSaving(true);
    void onSave(draft).then((isSaved) => {
      setSaving(false);
      if (isSaved) onClose();
    });
  };
  const close = (): void => {
    if (!isDirty || confirmOnTarget(SKILL_WORDS.discard)) onClose();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
    if (!(event.metaKey || event.ctrlKey) || (event.key !== 's' && event.key !== 'Enter')) return;
    event.preventDefault();
    save();
  };
  return { draft, set, problem, canSave: !problem && !isSaving, isDirty, save, close, onKeyDown };
}

export function SkillEditor(props: Readonly<Props>): ReactElement {
  const form = useSkillForm(props);
  return (
    <div className="ws-card agp-form" role="group" aria-label={props.start.id ? 'Edit skill' : 'New skill'} onKeyDown={form.onKeyDown}>
      <Fields draft={form.draft} set={form.set} />
      <div className="agp-form-row">
        <span className="agp-dim" role="status">
          {form.isDirty ? form.problem : ''}
        </span>
        <span className="ws-flex" />
        <button type="button" className="ws-btn ws-btn--sm" onClick={form.close}>
          Cancel
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-save" disabled={!form.canSave} onClick={form.save}>
          Save
        </button>
      </div>
    </div>
  );
}
