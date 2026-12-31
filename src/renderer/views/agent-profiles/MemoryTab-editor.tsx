// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of an entry of the memory, to add one and to change one in place.
import { useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import { AGENT_MEMORY_TEXT_MAX, type AgentMemory, type AgentMemoryDraft, type AgentMemoryKind } from '../../../../shared/src/agent-knowledge';
import { startProjects } from './agent-actions';
import { scopeName } from './MemoryTab-parts';

const KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];

export type MemoryFields = Required<AgentMemoryDraft>;

export const newFields = (projectId: string | null): MemoryFields => ({ text: '', kind: 'fact', projectId, pinned: false });

export const fieldsOfEntry = ({ text, kind, projectId, pinned }: AgentMemory): MemoryFields => ({ text, kind, projectId, pinned });

interface Props {
  start: MemoryFields;
  /** false when main refused it: the fields stay. */
  onSave: (fields: MemoryFields) => Promise<boolean>;
  onClose: () => void;
}

/** The projects offered, with the one of the entry even when it takes no new session. */
function scopes(current: string | null): { id: string; name: string }[] {
  const projects = startProjects().map(({ id, name }) => ({ id, name }));
  if (current !== null && !projects.some((project) => project.id === current)) projects.push({ id: current, name: scopeName(current) });
  return projects;
}

function Choices({ fields, set }: Readonly<{ fields: MemoryFields; set: (change: Partial<MemoryFields>) => void }>): ReactElement {
  return (
    <>
      <select className="settings-select" aria-label="Kind" value={fields.kind} onChange={(event) => set({ kind: KINDS.find((kind) => kind === event.target.value) ?? 'fact' })}>
        {KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kind}
          </option>
        ))}
      </select>
      <select className="settings-select" aria-label="Scope" value={fields.projectId ?? ''} onChange={(event) => set({ projectId: event.target.value || null })}>
        <option value="">Everywhere</option>
        {scopes(fields.projectId).map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      <label className="agp-check">
        <input type="checkbox" checked={fields.pinned} onChange={(event) => set({ pinned: event.target.checked })} /> Pinned
      </label>
    </>
  );
}

export function MemoryEditor({ start, onSave, onClose }: Readonly<Props>): ReactElement {
  const [fields, setFields] = useState(start);
  const [isSaving, setSaving] = useState(false);
  const set = (change: Partial<MemoryFields>): void => setFields((now) => ({ ...now, ...change }));
  const canSave = !isSaving && !!fields.text.trim();
  const submit = (event?: SyntheticEvent): void => {
    event?.preventDefault();
    if (!canSave) return;
    setSaving(true);
    void onSave({ ...fields, text: fields.text.trim() }).then((isSaved) => {
      setSaving(false);
      if (isSaved) onClose();
    });
  };
  return (
    <form
      className="agp-form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
      }}
    >
      <textarea className="settings-input agp-area" aria-label="Memory" autoFocus rows={3} maxLength={AGENT_MEMORY_TEXT_MAX} value={fields.text} onChange={(event) => set({ text: event.target.value })} />
      <div className="agp-form-row">
        <Choices fields={fields} set={set} />
        <span className="agp-dim">
          {fields.text.length} of {AGENT_MEMORY_TEXT_MAX}
        </span>
        <span className="ws-flex" />
        <button type="button" className="ws-btn ws-btn--sm" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary" disabled={!canSave}>
          Save
        </button>
      </div>
    </form>
  );
}
