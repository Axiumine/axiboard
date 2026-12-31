// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A skill out of a session, to correct before it is saved, with what was noticed in its text.

import { useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { useAgentRequest } from '@/agents/api';
import { ErrorText, Field, Hint, Label, PrimaryButton } from '@/components/form';
import { useConnection } from '@/store/connection';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX, type AgentSkillDraft } from '@axiboard/shared/agent-knowledge';
import { SKILL_WORDS, skillProblem } from '@axiboard/shared/agents-knowledge-skills';
import type { AgentLearnResult } from '@axiboard/shared/remote/dto-agents-learn';
import { colors } from '@/theme';
import { QuietButton } from './LearnPage';

type Props = { result: Extract<AgentLearnResult, { kind: 'skill' }>; onDirty: (dirty: boolean) => void; onSaved: () => void; onCancel: () => void };

function Fields({ draft, set }: { draft: AgentSkillDraft; set: (change: Partial<AgentSkillDraft>) => void }) {
  return (
    <>
      <Label>Name</Label>
      <Field value={draft.name} onChangeText={(name) => set({ name })} mono maxLength={AGENT_SKILL_NAME_MAX} placeholder={SKILL_WORDS.namePlaceholder} accessibilityLabel="Name" />
      <Label>Description</Label>
      <Field value={draft.description} onChangeText={(description) => set({ description })} multiline maxLength={AGENT_SKILL_DESCRIPTION_MAX} autoCapitalize="sentences" placeholder={SKILL_WORDS.descriptionPlaceholder} accessibilityLabel="Description" />
      <Label>Skill text</Label>
      <Field value={draft.body} onChangeText={(body) => set({ body })} multiline mono scrollEnabled maxLength={AGENT_SKILL_BODY_MAX} style={{ maxHeight: 360 }} placeholder={SKILL_WORDS.bodyPlaceholder} accessibilityLabel="Skill text" />
    </>
  );
}

export function SkillResult({ result, onDirty, onSaved, onCancel }: Props) {
  const start = result.draft;
  const [draft, setDraft] = useState(start);
  const online = useConnection((s) => s.status.state === 'online');
  const { busy, error, run } = useAgentRequest();
  const problem = skillProblem(draft, []);
  const isDirty = draft.name !== start.name || draft.description !== start.description || draft.body !== start.body;
  const set = (change: Partial<AgentSkillDraft>) => {
    const next = { ...draft, ...change };
    setDraft(next);
    onDirty(next.name !== start.name || next.description !== start.description || next.body !== start.body);
  };
  const save = async () => {
    if (await run('save-agent-skill', [result.profileId, draft])) onSaved();
  };
  return (
    <>
      {result.warnings.map((warning) => (
        <Text key={warning} style={styles.warning}>
          {warning}
        </Text>
      ))}
      <Fields draft={draft} set={set} />
      {isDirty && problem ? <Hint>{problem}</Hint> : null}
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label="Save" busy={busy} disabled={!!problem || !online} onPress={() => void save()} />
      <QuietButton label="Cancel" onPress={onCancel} />
    </>
  );
}

const styles = StyleSheet.create({
  warning: { color: colors.attention, fontSize: 13, lineHeight: 18 },
});
