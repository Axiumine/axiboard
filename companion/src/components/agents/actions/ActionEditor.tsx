// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The name, the prompt, the place and the shortcut of an action, new or changed.

import { useNavigation, usePreventRemove } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';

import { useAgentRead, useAgentRequest } from '@/agents/api';
import { useMounted } from '@/agents/knowledge/hooks';
import { Chips, ErrorText, Field, Hint, Label, PrimaryButton } from '@/components/form';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { AGENT_ACTION_PROMPT_MAX, AGENT_PLACEHOLDERS, type AgentAction } from '@axiboard/shared/agent-knowledge';
import { checkKeys } from '@axiboard/shared/agents-actions-model';
import { DISCARD_ACTION, PLACEHOLDER_MEANINGS, type ActionFields } from '@axiboard/shared/agents-actions-text';
import { useComputerShortcuts } from '@/keys/queries';
import { ShortcutField, useKeysOnMac } from './ShortcutField';

type Change = (change: Partial<ActionFields>) => void;

export const isDirty = (fields: ActionFields, start: ActionFields): boolean => fields.name !== start.name || fields.prompt !== start.prompt || fields.opens !== start.opens || fields.shortcut !== start.shortcut;

/** Asks before what was written is lost. */
export function askDiscard(discard: () => void): void {
  Alert.alert(DISCARD_ACTION, undefined, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Discard', style: 'destructive', onPress: discard },
  ]);
}

function Placeholders({ insert }: { insert: (placeholder: string) => void }) {
  return (
    <View>
      {AGENT_PLACEHOLDERS.map((placeholder) => (
        <Pressable key={placeholder} onPress={() => insert(placeholder)} style={styles.placeholder} accessibilityRole="button" accessibilityLabel={`Insert ${placeholder}, ${PLACEHOLDER_MEANINGS[placeholder]}`}>
          <Text style={styles.code}>{placeholder}</Text>
          <Text style={styles.meaning}>{PLACEHOLDER_MEANINGS[placeholder]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

type Keys = { save: () => unknown; cancel: () => void };

/** In Axiboard Remote, as on the desktop: Cmd or Ctrl with S or Enter saves, Escape cancels. */
const keysOfForm =
  ({ save, cancel }: Keys): NonNullable<TextInputProps['onKeyPress']> =>
  (event) => {
    if (!ON_COMPUTER) return;
    const { key, metaKey, ctrlKey } = event.nativeEvent as { key: string; metaKey?: boolean; ctrlKey?: boolean };
    const saves = (metaKey || ctrlKey) && (key === 's' || key === 'Enter');
    if (!saves && key !== 'Escape') return;
    event.preventDefault();
    if (saves) void save();
    else cancel();
  };

interface FieldsProps {
  fields: ActionFields;
  set: Change;
  check: { refused: string; warning: string };
  onKeyPress: NonNullable<TextInputProps['onKeyPress']>;
}

function Fields({ fields, set, check, onKeyPress }: FieldsProps) {
  const selection = useRef<{ start: number; end: number } | null>(null);
  const insert = (placeholder: string) => {
    const at = selection.current ?? { start: fields.prompt.length, end: fields.prompt.length };
    set({ prompt: `${fields.prompt.slice(0, at.start)}${placeholder}${fields.prompt.slice(at.end)}` });
    selection.current = { start: at.start + placeholder.length, end: at.start + placeholder.length };
  };
  return (
    <>
      <Field value={fields.name} onChangeText={(name) => set({ name })} placeholder="Name" accessibilityLabel="Name" maxLength={60} autoCapitalize="sentences" autoFocus={ON_COMPUTER} onKeyPress={onKeyPress} />
      <Field
        value={fields.prompt}
        onChangeText={(prompt) => set({ prompt })}
        placeholder="What the agent is asked."
        accessibilityLabel="Prompt"
        maxLength={AGENT_ACTION_PROMPT_MAX}
        multiline
        autoCapitalize="sentences"
        onKeyPress={onKeyPress}
        onSelectionChange={(event) => (selection.current = event.nativeEvent.selection)}
      />
      <Placeholders insert={insert} />
      <Label>Opens</Label>
      <Chips
        items={[
          { key: 'ask', label: 'Ask' },
          { key: 'session', label: 'New session' },
        ]}
        selected={fields.opens}
        onSelect={(opens) => set({ opens })}
      />
      <Label>Shortcut</Label>
      <ShortcutField keys={fields.shortcut} onChange={(shortcut) => set({ shortcut })} />
      {check.refused ? <ErrorText>{check.refused}</ErrorText> : check.warning ? <Hint>{check.warning}</Hint> : null}
    </>
  );
}

/** Where the user would lose what was written by leaving the screen, they are asked first. */
function useHeld(dirty: boolean): void {
  const navigation = useNavigation();
  usePreventRemove(dirty, ({ data }) => askDiscard(() => navigation.dispatch(data.action)));
}

interface Props {
  profileId: string;
  start: ActionFields;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
}

function useActionForm({ profileId, start, onDirty, onClose }: Props) {
  const [fields, setFields] = useState(start);
  const request = useAgentRequest();
  const mounted = useMounted();
  const all = useAgentRead('get-agent-actions', [null]);
  const actions: readonly AgentAction[] = Array.isArray(all.data) ? all.data : [];
  const mac = useKeysOnMac(fields.shortcut);
  const changes = useComputerShortcuts().data?.changes ?? {};
  const check = checkKeys(fields.shortcut, fields.id, { changes, actions, mac });
  // Keys kept as they were are no reason to hold back the rest.
  const refused = !!check.refused && fields.shortcut !== start.shortcut;
  const dirty = isDirty(fields, start);
  useHeld(dirty);
  const set: Change = (change) => {
    const next = { ...fields, ...change };
    setFields(next);
    onDirty(isDirty(next, start));
  };
  const canSave = !request.busy && !refused && !!fields.name.trim() && !!fields.prompt.trim();
  const save = async () => {
    if (!canSave) return;
    const saved = await request.run('save-agent-action', [profileId, { ...fields, name: fields.name.trim() }]);
    // Answered after this editor was let go: `onClose` would close the one opened since.
    if (saved && mounted.current) onClose();
  };
  const cancel = () => (dirty ? askDiscard(onClose) : onClose());
  return { fields, set, check, canSave, save, cancel, busy: request.busy, error: request.error };
}

export function ActionEditor(props: Props) {
  const form = useActionForm(props);
  return (
    <View style={styles.card} accessibilityLabel={props.start.id ? 'Edit action' : 'New action'}>
      <Text style={styles.title}>{props.start.id ? 'Edit action' : 'New action'}</Text>
      <Fields fields={form.fields} set={form.set} check={form.check} onKeyPress={keysOfForm(form)} />
      <ErrorText>{form.error}</ErrorText>
      <PrimaryButton label="Save" busy={form.busy} disabled={!form.canSave} onPress={() => void form.save()} />
      <Pressable onPress={form.cancel} style={styles.cancel} accessibilityRole="button">
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { margin: spacing.lg, padding: spacing.md, gap: spacing.sm, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  placeholder: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  code: { color: colors.accent, fontFamily: 'Menlo', fontSize: 13 },
  meaning: { color: colors.textFaint, fontSize: 12 },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: colors.textDim, fontSize: 15 },
});
