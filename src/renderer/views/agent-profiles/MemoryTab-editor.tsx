// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of an entry of the memory, to add one and to change one in place.
import { useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import { AGENT_EVIDENCE_MAX, AGENT_MEMORY_TEXT_MAX, isEvidenceNote, type AgentMemory, type AgentMemoryDraft, type AgentMemoryKind } from '../../../../shared/src/agent-knowledge';
import { confirmOnTarget } from '../../ui/overlay-target';
import { startProjects } from './agent-actions';
import { useAgentData } from './agent-knowledge-data';
import { ALL, EVERYWHERE, REPOSITORY } from './MemoryTab-model';
import { repositoryLabel, scopeName } from './MemoryTab-parts';
import { useUnsaved } from './unsaved-editors';

const KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];

export type MemoryFields = Required<AgentMemoryDraft>;

/** The fields of a new entry, in the scope the list shows. */
export function newFields(filter: string): MemoryFields {
  const repository = filter.startsWith(REPOSITORY) ? filter.slice(REPOSITORY.length) : null;
  const projectId = repository !== null || filter === ALL || filter === EVERYWHERE ? null : filter;
  return { text: '', kind: 'fact', projectId, repository, pinned: false, evidence: [] };
}

export const fieldsOfEntry = ({ text, kind, projectId, repository, pinned, evidence }: AgentMemory): MemoryFields => ({ text, kind, projectId, repository, pinned, evidence: evidence.filter((one) => !isEvidenceNote(one)) });

/** What is typed in the field of the files and symbols, one item each. */
export const citedOf = (typed: string): string[] =>
  typed
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean);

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

type SetFields = (change: Partial<MemoryFields>) => void;

const NO_REPOSITORIES: { key: string }[] = [];

/** Everywhere, a project, or a repository, which holds in every project that has its folder. */
function ScopeSelect({ fields, set }: Readonly<{ fields: MemoryFields; set: SetFields }>): ReactElement {
  const { data } = useAgentData<{ key: string }[]>('repositories', () => window.api.getAgentRepositories(), NO_REPOSITORIES);
  const keys = data.map((one) => one.key);
  if (fields.repository !== null && !keys.includes(fields.repository)) keys.push(fields.repository);
  const value = fields.repository === null ? (fields.projectId ?? '') : `${REPOSITORY}${fields.repository}`;
  const pick = (picked: string): void => {
    const repository = picked.startsWith(REPOSITORY) ? picked.slice(REPOSITORY.length) : null;
    set({ repository, projectId: repository === null ? picked || null : null });
  };
  return (
    <select className="settings-select" aria-label="Scope" value={value} onChange={(event) => pick(event.target.value)}>
      <option value="">Everywhere</option>
      {scopes(fields.projectId).map((project) => (
        <option key={project.id} value={project.id}>
          {project.name}
        </option>
      ))}
      {keys.map((key) => (
        <option key={key} value={`${REPOSITORY}${key}`} title={key}>
          {repositoryLabel(key, keys)}
        </option>
      ))}
    </select>
  );
}

function Choices({ fields, set }: Readonly<{ fields: MemoryFields; set: SetFields }>): ReactElement {
  return (
    <>
      <select className="settings-select" aria-label="Kind" value={fields.kind} onChange={(event) => set({ kind: KINDS.find((kind) => kind === event.target.value) ?? 'fact' })}>
        {KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {kind}
          </option>
        ))}
      </select>
      <ScopeSelect fields={fields} set={set} />
      <label className="agp-check">
        <input type="checkbox" checked={fields.pinned} onChange={(event) => set({ pinned: event.target.checked })} /> Pinned
      </label>
    </>
  );
}

/** The fields of an entry and whether they can be saved. */
function useMemoryForm(start: MemoryFields, onSave: Props['onSave'], onClose: () => void) {
  const [fields, setFields] = useState(start);
  const [cited, setCited] = useState(start.evidence.join(', '));
  const [isSaving, setSaving] = useState(false);
  const set: SetFields = (change) => setFields((now) => ({ ...now, ...change }));
  const canSave = !isSaving && !!fields.text.trim() && citedOf(cited).length <= AGENT_EVIDENCE_MAX;
  const isDirty = JSON.stringify(fields) !== JSON.stringify(start) || cited !== start.evidence.join(', ');
  useUnsaved(isDirty);
  const close = (): void => {
    if (!isDirty || confirmOnTarget('Discard what you wrote of this memory?')) onClose();
  };
  const submit = (event?: SyntheticEvent): void => {
    event?.preventDefault();
    if (!canSave) return;
    setSaving(true);
    void onSave({ ...fields, text: fields.text.trim(), evidence: citedOf(cited) }).then((isSaved) => {
      setSaving(false);
      if (isSaved) onClose();
    });
  };
  return { fields, set, cited, setCited, canSave, submit, close };
}

export function MemoryEditor({ start, onSave, onClose }: Readonly<Props>): ReactElement {
  const { fields, set, cited, setCited, canSave, submit, close } = useMemoryForm(start, onSave, onClose);
  return (
    <form
      className="agp-form"
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') close();
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
      }}
    >
      <textarea className="settings-input agp-area" aria-label="Memory" autoFocus rows={3} maxLength={AGENT_MEMORY_TEXT_MAX} value={fields.text} onChange={(event) => set({ text: event.target.value })} />
      <input className="settings-input" aria-label="Files and symbols it cites" placeholder="Files and symbols it cites, separated by commas (optional)" value={cited} onChange={(event) => setCited(event.target.value)} />
      <div className="agp-form-row">
        <Choices fields={fields} set={set} />
        <span className="agp-dim">
          {fields.text.length} of {AGENT_MEMORY_TEXT_MAX}
        </span>
        <span className="ws-flex" />
        <button type="button" className="ws-btn ws-btn--sm" onClick={close}>
          Cancel
        </button>
        <button type="submit" className="ws-btn ws-btn--sm ws-btn--primary" disabled={!canSave}>
          Save
        </button>
      </div>
    </form>
  );
}
