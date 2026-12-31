// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One entry of the memory: a proposal with its yes and no, or an entry in use with its pin, edit, move and delete.

import { router } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { useAgentSend } from '@/agents/api';
import { confirm, useOnce, useProjectNames } from '@/agents/knowledge/hooks';
import { relativeTime } from '@/sessions/model';
import { useSessionTitle } from '@/sessions/titles';
import { isEvidenceNote, type AgentMemory } from '@axiboard/shared/agent-knowledge';
import { MEMORY_WITHOUT_SESSION, MEMORY_WORDS, memoryStaleText, repositoryLabel, scopeLabel } from '@axiboard/shared/agents-knowledge-memory';
import { Actions, styles } from './parts';

/** Scope, origin, age and what it cites, under the text of an entry. */
function About({ entry }: { entry: AgentMemory }) {
  const { nameOf } = useProjectNames();
  const sessionId = entry.sourceSessionId;
  const title = useSessionTitle(sessionId ?? undefined);
  const scope = entry.repository === null ? scopeLabel(entry.projectId, nameOf(entry.projectId)) : repositoryLabel(entry.repository);
  const origin = sessionId ? `from ${title || 'a session'}` : MEMORY_WITHOUT_SESSION[entry.by];
  return (
    <View>
      <Text style={styles.note}>{[scope, sessionId ? null : origin, relativeTime(entry.updatedAt)].filter(Boolean).join(' · ')}</Text>
      {entry.evidence.map((one) => (
        <Text key={one} style={isEvidenceNote(one) ? styles.note : [styles.name, styles.note]}>
          {one}
        </Text>
      ))}
      {sessionId ? (
        <Pressable onPress={() => router.push({ pathname: '/session/[id]', params: { id: sessionId } })} style={styles.linkBox} accessibilityRole="link">
          <Text style={styles.link}>{origin}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** What a proposal would do, against the entry it changes or removes. */
function ProposalText({ entry, replaced }: { entry: AgentMemory; replaced: AgentMemory | undefined }) {
  if (!replaced) return <Text style={styles.text}>{entry.removes ? `Remove: ${entry.text}` : entry.text}</Text>;
  return (
    <View accessible accessibilityLabel={entry.removes ? `Proposed removal: ${replaced.text}` : `Proposed change from: ${replaced.text}. To: ${entry.text}`}>
      <Text style={styles.removed}>{replaced.text}</Text>
      {entry.removes ? null : <Text style={styles.text}>{entry.text}</Text>}
    </View>
  );
}

export function ProposalEntry({ entry, replaced, onEdit }: { entry: AgentMemory; replaced: AgentMemory | undefined; onEdit: () => void }) {
  const { send } = useAgentSend();
  const [busy, once] = useOnce();
  const decide = (accept: boolean) => void once(() => send('decide-agent-memory', [entry.id, accept]));
  return (
    <View style={styles.item}>
      {entry.removes ? <Text style={styles.warn}>Remove this entry</Text> : null}
      {entry.replaces && !entry.removes ? <Text style={styles.warn}>Change an entry</Text> : null}
      <ProposalText entry={entry} replaced={replaced} />
      <About entry={entry} />
      <Actions items={[{ label: 'Accept', disabled: busy, onPress: () => decide(true) }, !entry.removes && { label: 'Edit', onPress: onEdit }, { label: 'Discard', disabled: busy, onPress: () => decide(false) }]} />
    </View>
  );
}

/** "No longer valid", with Verify: looked at again, and what is still missing passed over only on the user's yes. */
function StaleNotice({ entry }: { entry: AgentMemory }) {
  const { send } = useAgentSend();
  const [busy, once] = useOnce();
  if (!entry.stale) return null;
  const verify = async () => {
    const first = await send('verify-agent-memory', [entry.id, false]);
    if (first?.stale && (await confirm(`Still ${first.stale}.`, MEMORY_WORDS.verifyNote, 'OK'))) await send('verify-agent-memory', [entry.id, true]);
  };
  return (
    <View style={styles.item}>
      <Text style={styles.warn}>{memoryStaleText(entry.staleReason)}</Text>
      <Actions items={[{ label: 'Verify', disabled: busy, onPress: () => void once(verify) }]} />
    </View>
  );
}

export function MemoryEntry({ entry, onEdit, onMove }: { entry: AgentMemory; onEdit: () => void; onMove: () => void }) {
  const { send } = useAgentSend();
  const [busy, once] = useOnce();
  const remove = async () => {
    if (await confirm(MEMORY_WORDS.deleteTitle, `${entry.text}\n\n${MEMORY_WORDS.deleteNote}`, 'Delete', true)) await send('remove-agent-memory', [entry.id]);
  };
  return (
    <View style={styles.item}>
      <Text style={styles.note}>{entry.kind}</Text>
      <StaleNotice entry={entry} />
      <Text style={styles.text}>{entry.text}</Text>
      <About entry={entry} />
      <Actions
        items={[
          { label: entry.pinned ? 'Unpin' : 'Pin', selected: entry.pinned, disabled: busy, onPress: () => void once(() => send('change-agent-memory', [entry.id, { pinned: !entry.pinned }])) },
          { label: 'Edit', onPress: onEdit },
          { label: 'Move to the repository…', onPress: onMove },
          { label: 'Delete', danger: true, disabled: busy, onPress: () => void once(remove) },
        ]}
      />
    </View>
  );
}
