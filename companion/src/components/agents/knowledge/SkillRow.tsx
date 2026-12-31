// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One skill in the list: on or off, what it is for, how often it was used, where it comes from.

import { Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { confirm, useOnce } from '@/agents/knowledge/hooks';
import { SwitchRow } from '@/components/form';
import { relativeTime } from '@/sessions/model';
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import { deleteSkillTitle, SKILL_WORDS, sourceText, usedText } from '@axiboard/shared/agents-knowledge-skills';
import { Actions, styles, Warnings } from './parts';
import { SkillFiles } from './SkillFiles';

/** `command`: '/slug:name' for Claude Code, '' for the others. */
export function SkillRow({ skill, command, onEdit }: { skill: AgentSkill; command: string; onEdit: () => void }) {
  const { send } = useAgentSend();
  const [busy, once] = useOnce();
  const remove = async () => {
    if (await confirm(deleteSkillTitle(skill.name), SKILL_WORDS.deleteNote, 'Delete', true)) await send('remove-agent-skill', [skill.id]);
  };
  const invalid = skill.invalid ?? [];
  const about = [usedText(skill.used), skill.lastUsedAt ? `Last used ${relativeTime(skill.lastUsedAt)}` : '', skill.source ? sourceText(skill.source) : ''];
  return (
    <View style={styles.item}>
      <Warnings warnings={skill.warnings} />
      <Text style={styles.name}>{skill.name}</Text>
      <Text style={styles.text}>{skill.description}</Text>
      {invalid.length ? (
        <>
          <Text style={styles.warn}>{invalid.length === 1 ? '1 step' : `${invalid.length} steps`} no longer valid:</Text>
          <Warnings warnings={invalid} />
        </>
      ) : null}
      <Text style={styles.note}>{about.filter(Boolean).join(' · ')}</Text>
      {command ? <Text style={[styles.name, styles.note]}>{command}</Text> : null}
      <SkillFiles skillId={skill.id} files={skill.files} filesHash={skill.filesHash} isProposal={false} />
      <SwitchRow label={`Use ${skill.name}`} value={skill.on} disabled={busy} onChange={(on) => void once(() => send('set-agent-skill-on', [skill.id, on]))} />
      <Actions
        items={[
          { label: 'Edit', name: `Edit ${skill.name}`, onPress: onEdit },
          { label: 'Delete', name: `Delete ${skill.name}`, danger: true, disabled: busy, onPress: () => void once(remove) },
        ]}
      />
    </View>
  );
}
