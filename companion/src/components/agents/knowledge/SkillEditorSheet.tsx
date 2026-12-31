// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name, the description and the text of a skill, new or changed. What was typed stays until it is saved or given up.

import { useState } from 'react';
import { View } from 'react-native';

import { useAgentRequest } from '@/agents/api';
import { confirm, useMounted, useOnce } from '@/agents/knowledge/hooks';
import { ErrorText, Field, Hint, PrimaryButton } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { AGENT_SKILL_BODY_MAX, AGENT_SKILL_DESCRIPTION_MAX, AGENT_SKILL_NAME_MAX, type AgentSkillDraft } from '@axiboard/shared/agent-knowledge';
import { SKILL_WORDS, skillProblem } from '@axiboard/shared/agents-knowledge-skills';
import { styles } from './parts';

/** `taken`: the names of the other skills. */
export function SkillEditorSheet({ profileId, start, taken, onClose }: { profileId: string; start: AgentSkillDraft; taken: readonly string[]; onClose: () => void }) {
  const [draft, setDraft] = useState(start);
  const request = useAgentRequest();
  const [saving, once] = useOnce();
  const mounted = useMounted();
  const set = (change: Partial<AgentSkillDraft>) => setDraft((now) => ({ ...now, ...change }));
  const dirty = draft.name !== start.name || draft.description !== start.description || draft.body !== start.body;
  const problem = skillProblem(draft, taken);
  const close = async () => {
    if (!dirty || (await confirm(SKILL_WORDS.discard, undefined, 'Discard', true))) onClose();
  };
  const save = () =>
    once(async () => {
      if (!problem && (await request.run('save-agent-skill', [profileId, draft])) && mounted.current) onClose();
    });
  return (
    <Sheet visible title={start.id ? 'Edit skill' : 'New skill'} onClose={() => void close()}>
      <View style={styles.sheet}>
        <Field value={draft.name} onChangeText={(name) => set({ name })} placeholder={SKILL_WORDS.namePlaceholder} maxLength={AGENT_SKILL_NAME_MAX} accessibilityLabel="Name" mono />
        <Field value={draft.description} onChangeText={(description) => set({ description })} placeholder={SKILL_WORDS.descriptionPlaceholder} maxLength={AGENT_SKILL_DESCRIPTION_MAX} autoCapitalize="sentences" autoCorrect multiline accessibilityLabel="Description" />
        <Field value={draft.body} onChangeText={(body) => set({ body })} placeholder={SKILL_WORDS.bodyPlaceholder} maxLength={AGENT_SKILL_BODY_MAX} multiline mono style={styles.area} accessibilityLabel="Skill text" />
        {dirty && problem ? <Hint>{problem}</Hint> : null}
        <ErrorText>{request.error}</ErrorText>
        <PrimaryButton label="Save" busy={saving} disabled={!!problem} onPress={() => void save()} />
      </View>
    </Sheet>
  );
}
