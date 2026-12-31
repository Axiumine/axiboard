// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The versions of an agent's instructions: read one, see what changed since, and put it back.

import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAgentRead, useAgentSend } from '@/agents/api';
import { dropDraft, showProfile, useDraft } from '@/agents/words/drafts';
import { ActivityButton, Failure, Loading } from '@/components/activity/ActivityParts';
import { MONO } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { relativeTime } from '@/sessions/model';
import { colors, spacing } from '@/theme';
import type { AgentProfile, AgentRevision } from '@axiboard/shared/agent-profile';
import { TextDiff } from './InstructionsProposal';
import { words } from './parts';

type Shown = { revision: number; diff: boolean } | null;

/** Puts a version back; what is not saved is given up only after a yes. */
function useRestore(agent: AgentProfile) {
  const { busy, send } = useAgentSend();
  const draft = useDraft(agent.id);
  const put = async (revision: number) => {
    const restored = await send('restore-agent-revision', [agent.id, revision]);
    if (!restored) return;
    showProfile(restored);
    dropDraft(agent.id);
  };
  const restore = (revision: number) => {
    if (busy) return;
    if (!draft) return void put(revision);
    Alert.alert(`Put version ${revision} back and give up the changes you have not saved?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'OK', onPress: () => void put(revision) },
    ]);
  };
  return { busy, restore };
}

export function InstructionsHistory({ agent, visible, onClose }: { agent: AgentProfile; visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} title="History" closeLabel="Close" onClose={onClose}>
      {visible ? <Versions agent={agent} /> : null}
    </Sheet>
  );
}

function Versions({ agent }: { agent: AgentProfile }) {
  const read = useAgentRead('get-agent-revisions', [agent.id]);
  const [shown, setShown] = useState<Shown>(null);
  const { busy, restore } = useRestore(agent);
  return (
    <View style={styles.sheet}>
      <Failure error={read.error} />
      {read.loading ? <Loading /> : null}
      {!read.data && !read.online ? <Text style={words.dim}>The computer is not connected.</Text> : null}
      {read.data?.map((version) => (
        <Version key={version.revision} agent={agent} version={version} shown={shown?.revision === version.revision ? shown : null} onShow={setShown} busy={busy} onRestore={() => restore(version.revision)} />
      ))}
    </View>
  );
}

function Version({ agent, version, shown, onShow, busy, onRestore }: { agent: AgentProfile; version: AgentRevision; shown: Shown; onShow: (shown: Shown) => void; busy: boolean; onRestore: () => void }) {
  const isCurrent = version.revision === agent.revision;
  const about = `${relativeTime(version.at)}${isCurrent ? ' · current' : ''}`;
  return (
    <View style={styles.version}>
      <Pressable onPress={() => onShow(shown ? null : { revision: version.revision, diff: false })} style={styles.name} accessibilityRole="button" accessibilityState={{ expanded: !!shown }}>
        <Text style={words.text}>Version {version.revision}</Text>
        <Text style={words.meta}>{about}</Text>
      </Pressable>
      {shown ? <VersionText agent={agent} version={version} diff={shown.diff} /> : null}
      {shown && !isCurrent ? (
        <View style={words.buttons}>
          <ActivityButton label={shown.diff ? 'See the text' : 'See what changed since'} onPress={() => onShow({ revision: version.revision, diff: !shown.diff })} />
          <ActivityButton label="Restore this version" busy={busy} onPress={onRestore} />
        </View>
      ) : null}
    </View>
  );
}

function VersionText({ agent, version, diff }: { agent: AgentProfile; version: AgentRevision; diff: boolean }) {
  if (diff) return <TextDiff before={version.instructions} after={agent.instructions} />;
  return (
    <Text style={styles.text} selectable>
      {version.instructions || 'Empty.'}
    </Text>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  version: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, paddingBottom: spacing.sm },
  name: { minHeight: 44, justifyContent: 'center' },
  text: { color: colors.text, fontFamily: MONO, fontSize: 12, lineHeight: 17 },
});
