// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of an entry of the memory, to add one and to change one. What was typed stays until it is saved or given up.

import { useState } from 'react';
import { View } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { confirm, useMounted, useOnce, useProjectNames } from '@/agents/knowledge/hooks';
import { ErrorText, Field, Hint, Label, PrimaryButton, SelectRow, SwitchRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { AGENT_EVIDENCE_MAX, AGENT_MEMORY_TEXT_MAX } from '@axiboard/shared/agent-knowledge';
import { citedOf, MEMORY_KINDS, MEMORY_WORDS, REPOSITORY, repositoryLabel, scopeLabel, type MemoryFields } from '@axiboard/shared/agents-knowledge-memory';
import { styles } from './parts';

const KIND_CHOICES = MEMORY_KINDS.map((kind) => ({ key: kind, label: kind }));

/** Everywhere, a project, or a repository, which holds in every project that has its folder. */
function ScopeSelect({ fields, onChange }: { fields: MemoryFields; onChange: (change: Partial<MemoryFields>) => void }) {
  const { nameOf, open } = useProjectNames();
  const repositories = useAgentRead('get-agent-repositories', []);
  const keys = (repositories.data ?? []).map((one) => one.key);
  if (fields.repository !== null && !keys.includes(fields.repository)) keys.push(fields.repository);
  // The project of the entry is offered even when it takes no new session.
  const projects = open.map(({ id, name }) => ({ key: id, label: name }));
  const current = fields.projectId;
  if (current !== null && !open.some((project) => project.id === current)) projects.push({ key: current, label: scopeLabel(current, nameOf(current)) });
  const value = fields.repository === null ? (fields.projectId ?? '') : `${REPOSITORY}${fields.repository}`;
  const pick = (picked: string) => {
    const repository = picked.startsWith(REPOSITORY) ? picked.slice(REPOSITORY.length) : null;
    onChange({ repository, projectId: repository === null ? picked || null : null });
  };
  const choices = [{ key: '', label: scopeLabel(null, '') }, ...projects, ...keys.map((key) => ({ key: `${REPOSITORY}${key}`, label: repositoryLabel(key, keys) }))];
  return <SelectRow title="Scope" choices={choices} selected={value} onSelect={pick} />;
}

function useForm(start: MemoryFields, onSave: (fields: MemoryFields) => Promise<boolean>, onClose: () => void) {
  const [fields, setFields] = useState(start);
  const [cited, setCited] = useState(start.evidence.join(', '));
  const [saving, once] = useOnce();
  const mounted = useMounted();
  const set = (change: Partial<MemoryFields>) => setFields((now) => ({ ...now, ...change }));
  const dirty = JSON.stringify(fields) !== JSON.stringify(start) || cited !== start.evidence.join(', ');
  const canSave = !!fields.text.trim() && citedOf(cited).length <= AGENT_EVIDENCE_MAX;
  const close = async () => {
    if (!dirty || (await confirm(MEMORY_WORDS.discard, undefined, 'Discard', true))) onClose();
  };
  const save = () =>
    once(async () => {
      if (canSave && (await onSave({ ...fields, text: fields.text.trim(), evidence: citedOf(cited) })) && mounted.current) onClose();
    });
  return { fields, set, cited, setCited, saving, canSave, close, save };
}

/** `id` null: a new entry of the agent; else the entry that is changed. */
export function MemoryEditorSheet({ profileId, id, start, onClose }: { profileId: string; id: string | null; start: MemoryFields; onClose: () => void }) {
  const request = useAgentRequest();
  const form = useForm(start, async (fields) => !!(id === null ? await request.run('add-agent-memory', [profileId, fields]) : await request.run('change-agent-memory', [id, fields])), onClose);
  const { fields, set } = form;
  return (
    <Sheet visible title={id === null ? 'New memory' : 'Edit memory'} onClose={() => void form.close()}>
      <View style={styles.sheet}>
        <Field value={fields.text} onChangeText={(text) => set({ text })} multiline maxLength={AGENT_MEMORY_TEXT_MAX} autoCapitalize="sentences" autoCorrect spellCheck accessibilityLabel="Memory" />
        <Hint>
          {fields.text.length} of {AGENT_MEMORY_TEXT_MAX}
        </Hint>
        <Field value={form.cited} onChangeText={form.setCited} multiline placeholder={MEMORY_WORDS.cites} accessibilityLabel="Files and symbols it cites" />
        <Label>Kind</Label>
        <SelectRow title="Kind" choices={KIND_CHOICES} selected={fields.kind} onSelect={(picked) => set({ kind: MEMORY_KINDS.find((kind) => kind === picked) ?? 'fact' })} />
        <Label>Scope</Label>
        <ScopeSelect fields={fields} onChange={set} />
        <SwitchRow label="Pinned" value={fields.pinned} onChange={(pinned) => set({ pinned })} />
        <ErrorText>{request.error}</ErrorText>
        <PrimaryButton label="Save" busy={form.saving} disabled={!form.canSave} onPress={() => void form.save()} />
      </View>
    </Sheet>
  );
}
