// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cards of the Overview for what the agent knows and can do: what waits for the user, its actions and its memory.

import { StyleSheet, Text, View } from 'react-native';

import { runAgentAction } from '@/agents/actions/run';
import { useAgentRead, useAgentSend } from '@/agents/api';
import { showProfile } from '@/agents/words/drafts';
import { useShowAgentTab } from '@/agents/words/reads';
import { ActivityButton } from '@/components/activity/ActivityParts';
import { PrimaryButton } from '@/components/form';
import { relativeTime } from '@/sessions/model';
import { spacing } from '@/theme';
import type { AgentSkill } from '@axiboard/shared/agent-knowledge';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { usedPercent } from '@axiboard/shared/agents-knowledge-memory';
import { isNewSkill } from '@axiboard/shared/agents-knowledge-skills';
import { memoryWords } from '@axiboard/shared/agents-words-overview';
import { Bar, Card, words } from './parts';

/** A profile that was not written by the user does not start until they say it may. */
function Approval({ agent }: { agent: AgentProfile }) {
  const { busy, send } = useAgentSend();
  const showTab = useShowAgentTab();
  const approve = async () => {
    if (busy) return;
    const approved = await send('approve-agent-profile', [agent.id]);
    if (approved) showProfile(approved);
  };
  return (
    <>
      <Text style={words.warn}>You did not write this agent here. Read its instructions and settings: it starts once you approve it.</Text>
      <PrimaryButton label="Approve" busy={busy} onPress={() => void approve()} />
      <View style={words.buttons}>
        <ActivityButton label="Read the instructions" onPress={() => showTab('instructions')} />
      </View>
    </>
  );
}

function Waiting({ text, button, onPress }: { text: string; button: string; onPress: () => void }) {
  return (
    <View style={styles.waiting}>
      <Text style={[words.text, styles.flex]}>{text}</Text>
      <ActivityButton label={button} onPress={onPress} />
    </View>
  );
}

const skillWords = (skill: AgentSkill): string => (isNewSkill(skill) ? `A new skill: ${skill.name}` : `A change to the skill ${skill.name}`);

/** The approval, the new instructions, the memories proposed and the changes to skills; nothing when nothing waits. */
export function NeedsYouCard({ agent }: { agent: AgentProfile }) {
  const memory = useAgentRead('get-agent-memory', [agent.id]).data;
  const changed = (useAgentRead('get-agent-skills', [agent.id]).data ?? []).filter((skill) => skill.proposal);
  const rewritten = !!useAgentRead('get-agent-trials', [agent.id]).data?.proposal;
  const proposed = memory?.entries.filter((entry) => entry.state === 'proposed').length ?? 0;
  const showTab = useShowAgentTab();
  const count = proposed + changed.length + Number(rewritten) + Number(!agent.approved);
  if (!count) return null;
  return (
    <Card title="Needs you" meta={`${count} to look at`}>
      {agent.approved ? null : <Approval agent={agent} />}
      {rewritten ? <Waiting text="A change of the instructions" button="See the change" onPress={() => showTab('instructions')} /> : null}
      {proposed ? <Waiting text={proposed === 1 ? '1 new memory proposed' : `${proposed} new memories proposed`} button="Review" onPress={() => showTab('memory')} /> : null}
      {changed.map((skill) => (
        <Waiting key={skill.id} text={skillWords(skill)} button="See the change" onPress={() => showTab('skills')} />
      ))}
    </Card>
  );
}

/** What a card says while there is nothing to show of a read; '' once there is. */
export function readWords(read: { data: unknown; error: Error | null; online: boolean }, empty = ''): string {
  if (read.error) return read.error.message;
  if (read.data) return empty;
  return read.online ? 'Loading…' : 'The computer is not connected.';
}

export function ActionsCard({ agent }: { agent: AgentProfile }) {
  const read = useAgentRead('get-agent-actions', [agent.id]);
  return (
    <Card title="Actions">
      {read.data?.length ? (
        <View style={words.buttons}>
          {read.data.map((action) => (
            <ActivityButton key={action.id} label={`▶ ${action.name}`} onPress={() => runAgentAction(action)} />
          ))}
        </View>
      ) : (
        <Text style={words.dim}>{readWords(read, 'None yet: the Actions tab makes one.')}</Text>
      )}
    </Card>
  );
}

export function MemoryCard({ agent }: { agent: AgentProfile }) {
  const read = useAgentRead('get-agent-memory', [agent.id]);
  const { data } = read;
  if (!data) {
    return (
      <Card title="Memory">
        <Text style={words.dim}>{readWords(read)}</Text>
      </Card>
    );
  }
  const percent = usedPercent(data.used, data.budget);
  return (
    <Card title="Memory" meta={`${percent}% of what fits`}>
      <Bar percent={percent} />
      <Text style={words.text}>{memoryWords(data.entries, relativeTime)}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
});
