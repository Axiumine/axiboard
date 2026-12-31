// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Skills tab: the changes its sessions propose, then the skills of this agent, to write, import and turn on or off.

import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { useHandoff } from '@/agents/handoff';
import { openLearn } from '@/agents/routes';
import type { AgentTabProps } from '@/agents/tabs';
import { usePullRefresh } from '@/components/PullRefresh';
import { Section } from '@/components/project/Section';
import { useCapability } from '@/store/connection';
import type { AgentSkill, AgentSkillDraft } from '@axiboard/shared/agent-knowledge';
import { isNewSkill, SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import { Actions, ReadState, styles } from './parts';
import { SkillEditorSheet } from './SkillEditorSheet';
import { SkillImportSheet } from './SkillImportSheet';
import { SkillProposal } from './SkillProposal';
import { SkillRow } from './SkillRow';

const BLANK: AgentSkillDraft = { name: '', description: '', body: '' };

/** What is open over the list. */
type Open = { kind: 'edit'; draft: AgentSkillDraft } | { kind: 'import' } | null;

/** A skill a model proposed for this agent opens in the editor, to be corrected before it is saved. */
function useOpen(profileId: string) {
  const [open, setOpen] = useState<Open>(null);
  const handed = useHandoff('skillDraft');
  const [taken, setTaken] = useState<typeof handed>(undefined);
  if (handed && handed !== taken) {
    setTaken(handed);
    if (handed.profileId === profileId) setOpen({ kind: 'edit', draft: handed.draft });
  }
  return [open, setOpen] as const;
}

function Head({ profileId, onOpen }: { profileId: string; onOpen: (open: Open) => void }) {
  const canLearn = useCapability('prepare-agent-learn');
  return (
    <View style={styles.head}>
      <Text style={styles.note}>{SKILL_WORDS.only}</Text>
      <Actions items={[{ label: 'Import…', onPress: () => onOpen({ kind: 'import' }) }, canLearn && { label: 'From a session…', onPress: () => openLearn({ mode: 'skill', profileId }) }, { label: 'New skill', onPress: () => onOpen({ kind: 'edit', draft: BLANK }) }]} />
    </View>
  );
}

function List({ profile, skills, onOpen }: { profile: AgentTabProps['profile']; skills: readonly AgentSkill[]; onOpen: (open: Open) => void }) {
  const listed = skills.filter((skill) => !isNewSkill(skill));
  const edit = ({ id, name, description, body }: AgentSkill) => onOpen({ kind: 'edit', draft: { id, name, description, body } });
  return (
    <>
      {skills.some((skill) => skill.proposal) ? (
        <View style={styles.head}>
          {skills.map((skill) => (
            <SkillProposal key={skill.id} skill={skill} />
          ))}
        </View>
      ) : null}
      <Section title={`Skills (${listed.length})`}>
        {listed.length ? null : <Text style={styles.text}>{SKILL_WORDS.empty}</Text>}
        {listed.map((skill) => (
          <SkillRow key={skill.id} skill={skill} command={profile.cli === 'claude' ? `/${profile.slug}:${skill.name}` : ''} onEdit={() => edit(skill)} />
        ))}
      </Section>
    </>
  );
}

export function SkillsTab({ profile }: AgentTabProps) {
  const read = useAgentRead('get-agent-skills', [profile.id]);
  const [open, setOpen] = useOpen(profile.id);
  const pull = usePullRefresh(() => read.reload());
  const close = () => setOpen(null);
  const skills = read.data;
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={pull}>
      <ReadState read={read}>
        {skills ? (
          <>
            <Head profileId={profile.id} onOpen={setOpen} />
            <List profile={profile} skills={skills} onOpen={setOpen} />
          </>
        ) : null}
      </ReadState>
      {open?.kind === 'edit' ? <SkillEditorSheet key={open.draft.id ?? ''} profileId={profile.id} start={open.draft} taken={(skills ?? []).filter((skill) => skill.id !== open.draft.id).map((skill) => skill.name)} onClose={close} /> : null}
      {open?.kind === 'import' ? <SkillImportSheet agentId={profile.id} onClose={close} /> : null}
    </ScrollView>
  );
}
