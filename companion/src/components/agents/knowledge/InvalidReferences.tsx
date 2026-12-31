// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "N references no longer valid", in a project's Activity tab: the paths and scripts its instruction files, and the
// memories and skills of its agents, cite and that are gone. Nothing shows when there is none or it cannot be read.

import { Pressable, Text } from 'react-native';

import { useAgentRead } from '@/agents/api';
import { openAgentPage } from '@/agents/routes';
import { Section } from '@/components/project/Section';
import { useCapability } from '@/store/connection';
import { times } from '@axiboard/shared/activity-text';
import { INVALID_REFERENCES_HINT } from '@axiboard/shared/agents-knowledge-memory';
import type { AgentInvalidReference } from '@axiboard/shared/remote/dto-agents-knowledge';
import { styles } from './parts';

/** The whole text, on as many lines as it takes: there is no pointer to read a cut one with. */
function Reference({ found }: { found: AgentInvalidReference }) {
  const { where, profileId, tab, text } = found;
  const open = profileId === null ? undefined : () => openAgentPage(profileId, tab ?? undefined);
  return (
    <Pressable onPress={open} disabled={!open} style={({ pressed }) => [styles.reference, pressed && styles.pressed]} accessibilityRole={open ? 'button' : undefined}>
      <Text style={styles.text}>{text}</Text>
      <Text style={styles.note}>{where}</Text>
    </Pressable>
  );
}

export function InvalidReferences({ projectId }: { projectId: string }) {
  // A computer without them is asked nothing.
  return useCapability('get-invalid-references') ? <Found projectId={projectId} /> : null;
}

function Found({ projectId }: { projectId: string }) {
  const found = useAgentRead('get-invalid-references', [projectId]).data;
  if (!found?.length) return null;
  return (
    <Section title={`${times(found.length, 'reference')} no longer valid`}>
      <Text style={styles.note}>{INVALID_REFERENCES_HINT}</Text>
      {found.map((one) => (
        <Reference key={`${one.where}:${one.text}`} found={one} />
      ))}
    </Section>
  );
}
