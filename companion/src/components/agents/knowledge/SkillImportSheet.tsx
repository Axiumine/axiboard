// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import…: the skills found on the computer and in a project, with what was noticed in each, to copy into an agent.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useOnce, useProjectNames } from '@/agents/knowledge/hooks';
import { ErrorText, Hint, PrimaryButton, SelectRow } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { colors } from '@/theme';
import type { AgentImportableSkill } from '@axiboard/shared/agent-knowledge';
import { foundFilesText, SKILL_WORDS } from '@axiboard/shared/agents-knowledge-skills';
import { ReadState, styles, Warnings } from './parts';

function Found({ skill, picked, onPick }: { skill: AgentImportableSkill; picked: boolean; onPick: () => void }) {
  // A screen reader hears what is seen: what was noticed in the text comes before the yes.
  const beside = foundFilesText(skill);
  const heard = [skill.name, ...skill.warnings, skill.description, skill.source, skill.path, beside].filter(Boolean).join(', ');
  return (
    <Pressable onPress={onPick} style={[styles.row, styles.item]} accessibilityRole="checkbox" accessibilityLabel={heard} accessibilityState={{ checked: picked }}>
      <Ionicons name={picked ? 'checkbox' : 'square-outline'} size={22} color={picked ? colors.accent : colors.textFaint} />
      <View style={styles.flex}>
        <Warnings warnings={skill.warnings} />
        <Text style={styles.name}>{skill.name}</Text>
        <Text style={styles.text}>{skill.description}</Text>
        <Text style={styles.note}>
          {skill.source} · {skill.path}
        </Text>
        {beside ? <Text style={styles.note}>{beside}</Text> : null}
      </View>
    </Pressable>
  );
}

export function SkillImportSheet({ agentId, onClose }: { agentId: string; onClose: () => void }) {
  const [projectId, setProjectId] = useState('');
  const [picked, setPicked] = useState<readonly string[]>([]);
  const { open } = useProjectNames();
  const read = useAgentRead('get-importable-skills', [projectId || null]);
  const request = useAgentRequest();
  const [busy, once] = useOnce();
  const paths = picked.filter((path) => read.data?.some((skill) => skill.path === path));
  const toggle = (path: string) => setPicked((now) => (now.includes(path) ? now.filter((one) => one !== path) : [...now, path]));
  const run = () =>
    once(async () => {
      if (await request.run('import-agent-skills', [agentId, paths])) onClose();
    });
  const places = [{ key: '', label: SKILL_WORDS.own }, ...open.map((project) => ({ key: project.id, label: `Yours and ${project.name}` }))];
  return (
    <Sheet visible title="Import skills" onClose={onClose}>
      <View style={styles.sheet}>
        <SelectRow title="Look in the project" choices={places} selected={projectId} onSelect={setProjectId} />
        <ReadState read={read}>
          {read.data?.length === 0 ? <Text style={styles.text}>{SKILL_WORDS.noneFound}</Text> : null}
          {read.data?.map((skill) => (
            <Found key={skill.path} skill={skill} picked={picked.includes(skill.path)} onPick={() => toggle(skill.path)} />
          ))}
        </ReadState>
        <Hint>{SKILL_WORDS.importNote}</Hint>
        <ErrorText>{request.error}</ErrorText>
        <PrimaryButton label={`Import ${paths.length || ''}`.trim()} busy={busy} disabled={!paths.length} onPress={() => void run()} />
      </View>
    </Sheet>
  );
}
