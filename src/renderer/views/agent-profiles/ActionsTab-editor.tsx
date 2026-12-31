// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name, the prompt, the place and the shortcut of an action, new or changed.
import { useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement, RefObject } from 'react';
import { present } from '../../../common/present';
import { AGENT_ACTION_PROMPT_MAX, AGENT_PLACEHOLDERS, type AgentActionDraft } from '../../../../shared/src/agent-knowledge';
import { shortcutChanges } from '../../app/shortcuts/bindings';
import { useValue } from '../../state/useStore';
import { confirmOnTarget } from '../../ui/overlay-target';
import { platformIsMac } from '../../terminal/platform';
import { checkKeys, type KeysCheck } from './ActionsTab-model';
import { ShortcutField } from './ActionsTab-shortcut-field';
import { allAgentActions } from './actions-store';
import { useUnsaved } from './unsaved-editors';

export type ActionFields = Required<Omit<AgentActionDraft, 'id'>> & { id?: string };

export const BLANK_ACTION: ActionFields = { name: '', prompt: '', opens: 'ask', shortcut: '' };

const MEANINGS: Record<string, string> = {
  '{{selection}}': 'the text selected when you run it',
  '{{project}}': 'the name of the project',
  '{{branch}}': 'the branch the folder is on',
};

type Change = (change: Partial<ActionFields>) => void;

function Placeholders({ prompt, area, set }: Readonly<{ prompt: string; area: RefObject<HTMLTextAreaElement | null>; set: Change }>): ReactElement {
  const insert = (placeholder: string): void => {
    const field = present(area.current, 'prompt field');
    set({ prompt: `${prompt.slice(0, field.selectionStart)}${placeholder}${prompt.slice(field.selectionEnd)}` });
    field.focus();
  };
  return (
    <ul className="agp-placeholders">
      {AGENT_PLACEHOLDERS.map((placeholder) => (
        <li key={placeholder}>
          <button type="button" className="agp-link agp-mono" onClick={() => insert(placeholder)}>
            {placeholder}
          </button>{' '}
          <span className="agp-dim">{MEANINGS[placeholder]}</span>
        </li>
      ))}
    </ul>
  );
}

function Fields({ fields, set, check }: Readonly<{ fields: ActionFields; set: Change; check: KeysCheck }>): ReactElement {
  const area = useRef<HTMLTextAreaElement>(null);
  return (
    <>
      <input className="settings-input" aria-label="Name" placeholder="Name" autoFocus maxLength={60} value={fields.name} onChange={(event) => set({ name: event.target.value })} />
      <textarea ref={area} className="settings-input agp-area" aria-label="Prompt" rows={5} maxLength={AGENT_ACTION_PROMPT_MAX} placeholder="What the agent is asked." value={fields.prompt} onChange={(event) => set({ prompt: event.target.value })} />
      <Placeholders prompt={fields.prompt} area={area} set={set} />
      <div className="agp-form-row">
        <label className="agp-check">
          Opens
          <select className="settings-select" value={fields.opens} onChange={(event) => set({ opens: event.target.value === 'session' ? 'session' : 'ask' })}>
            <option value="ask">Ask</option>
            <option value="session">New session</option>
          </select>
        </label>
        <span className="agp-check">
          Shortcut
          <ShortcutField keys={fields.shortcut} onChange={(shortcut) => set({ shortcut })} />
        </span>
      </div>
      {check.refused || check.warning ? (
        <div className={check.refused ? 'agp-tag-warn' : 'agp-dim'} role="alert">
          {check.refused || check.warning}
        </div>
      ) : null}
    </>
  );
}

interface Props {
  start: ActionFields;
  /** false when main refused it: the fields stay. */
  onSave: (fields: ActionFields) => Promise<boolean>;
  onClose: () => void;
}

function useActionForm({ start, onSave, onClose }: Readonly<Props>) {
  const [fields, setFields] = useState(start);
  const [isSaving, setSaving] = useState(false);
  const changes = useValue(shortcutChanges);
  const actions = useValue(allAgentActions);
  const check = checkKeys(fields.shortcut, fields.id, { changes, actions, mac: platformIsMac() });
  // Keys kept as they were are no reason to hold back the rest.
  const isRefused = !!check.refused && fields.shortcut !== start.shortcut;
  const canSave = !isSaving && !isRefused && !!fields.name.trim() && !!fields.prompt.trim();
  const set: Change = (change) => setFields((now) => ({ ...now, ...change }));
  const isDirty = fields.name !== start.name || fields.prompt !== start.prompt || fields.opens !== start.opens || fields.shortcut !== start.shortcut;
  useUnsaved(isDirty);
  const close = (): void => {
    if (!isDirty || confirmOnTarget('Discard what you wrote of this action?')) onClose();
  };
  const save = (): void => {
    if (!canSave) return;
    setSaving(true);
    void onSave({ ...fields, name: fields.name.trim() }).then((isSaved) => {
      setSaving(false);
      if (isSaved) onClose();
    });
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') close();
    if (!(event.metaKey || event.ctrlKey) || (event.key !== 's' && event.key !== 'Enter')) return;
    event.preventDefault();
    save();
  };
  return { fields, set, check, canSave, save, close, onKeyDown };
}

export function ActionEditor(props: Readonly<Props>): ReactElement {
  const form = useActionForm(props);
  return (
    <div className="ws-card agp-form" role="group" aria-label={props.start.id ? 'Edit action' : 'New action'} onKeyDown={form.onKeyDown}>
      <Fields fields={form.fields} set={form.set} check={form.check} />
      <div className="agp-form-row">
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
