// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab: prompts with a name and a place to run, sorted as the user wants them.

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { useAgentRead } from '@/agents/api';
import type { AgentTabProps } from '@/agents/tabs';
import { Section, SectionLink } from '@/components/project/Section';
import { colors, spacing } from '@/theme';
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import { ACTIONS_INTRO, BLANK_ACTION, NO_ACTIONS, type ActionFields } from '@axiboard/shared/agents-actions-text';
import { ActionEditor, askDiscard } from './ActionEditor';
import { ActionRow } from './ActionRow';

const fieldsOf = ({ id, name, prompt, opens, shortcut }: AgentAction): ActionFields => ({ id, name, prompt, opens, shortcut });

/** The action being written: another one is asked for only after what was written is let go. */
function useEditing() {
  const [editing, setEditing] = useState<{ start: ActionFields; turn: number } | null>(null);
  const dirty = useRef(false);
  const open = (start: ActionFields | null) => {
    dirty.current = false;
    setEditing(start ? { start, turn: (editing?.turn ?? 0) + 1 } : null);
  };
  const edit = (start: ActionFields) => (dirty.current ? askDiscard(() => open(start)) : open(start));
  return { editing, edit, close: () => open(null), onDirty: (now: boolean) => (dirty.current = now) };
}

function Note({ read }: { read: { loading: boolean; error: Error | null; online: boolean; reload: () => unknown } }) {
  if (read.error) {
    return (
      <View style={styles.note}>
        <Text style={styles.error}>{read.error.message}</Text>
        <SectionLink label="Try again" onPress={() => void read.reload()} />
      </View>
    );
  }
  if (!read.online) return <Text style={[styles.note, styles.dim]}>The computer is not connected.</Text>;
  return <ActivityIndicator color={colors.accent} style={styles.note} />;
}

export function ActionsTab({ profile }: AgentTabProps) {
  const read = useAgentRead('get-agent-actions', [profile.id]);
  const { editing, edit, close, onDirty } = useEditing();
  const scroll = useRef<ScrollViewInstance>(null);
  // The form is at the top: an action far down the list is edited there, so it is brought into view.
  const turn = editing?.turn;
  useEffect(() => {
    if (turn) scroll.current?.scrollTo({ y: 0 });
  }, [turn]);
  const actions = Array.isArray(read.data) ? read.data : null;
  return (
    <ScrollView ref={scroll} contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      {editing ? <ActionEditor key={editing.turn} profileId={profile.id} start={editing.start} onDirty={onDirty} onClose={close} /> : null}
      {actions ? (
        <Section title={actions.length ? `Actions · ${actions.length}` : 'Actions'}>
          <Text style={styles.dim}>{ACTIONS_INTRO}</Text>
          <SectionLink label="New action" onPress={() => edit(BLANK_ACTION)} />
          {actions.length ? null : <Text style={styles.dim}>{NO_ACTIONS}</Text>}
          {actions.map((action, index) => (
            <ActionRow key={action.id} action={action} index={index} count={actions.length} onEdit={() => edit(fieldsOf(action))} />
          ))}
        </Section>
      ) : (
        <Note read={read} />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  note: { padding: spacing.lg },
  dim: { color: colors.textFaint, fontSize: 13 },
  error: { color: colors.danger, fontSize: 13 },
});
