// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/form';
import { Sheet } from '@/components/Sheet';
import { closeWith, layoutPort, type OpenEdit } from '@/overview/edit/open-edits';
import { colors, spacing } from '@/theme';
import { replacesUnreadable, type EditScope } from '@axiboard/shared/overview/edit';
import { followCommon } from '@axiboard/shared/overview/edit-save';
import type { EditState } from '@axiboard/shared/overview/edit-store';
import { followText, SCOPES, scopeHint, UNREADABLE } from '@axiboard/shared/overview/edit-words';
import { Heading, TOUCH } from './controls';

const ORDER: readonly EditScope[] = ['all', 'project'];

type ScopeChoiceProps = { scope: EditScope; hint: string; isOn: boolean; onPress: () => void };

function ScopeChoice({ scope, hint, isOn, onPress }: ScopeChoiceProps) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.scope, pressed && styles.pressed]} accessibilityRole="radio" accessibilityLabel={`${SCOPES[scope]}. ${hint}`} aria-checked={isOn}>
      <Ionicons name={isOn ? 'radio-button-on' : 'radio-button-off'} size={20} color={isOn ? colors.accent : colors.textFaint} />
      <View style={styles.words}>
        <Text style={styles.name}>{SCOPES[scope]}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
    </Pressable>
  );
}

/** Removes the project's own Overview, once the user said yes; the edit ends with the common one on screen. */
function useCommon(open: OpenEdit, base: EditState['edit']['base']): { isBusy: boolean; ask: () => void } {
  const [isBusy, setIsBusy] = useState(false);
  const { id, name } = open.project;
  const follow = async () => {
    setIsBusy(true);
    const result = await followCommon(layoutPort, id, base);
    setIsBusy(false);
    if (result.state === 'saved') await closeWith(open, result.shown);
    else Alert.alert('The project keeps its own Overview', result.message);
  };
  const ask = () =>
    Alert.alert('Use the common overview?', followText(name), [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Use the common overview',
        style: 'destructive',
        onPress: () => {
          void follow();
        },
      },
    ]);
  return { isBusy, ask };
}

type ScopeProps = {
  open: OpenEdit;
  edit: EditState['edit'];
  onChosen: (scope: EditScope) => void;
};

function Scope({ open, edit, onChosen }: ScopeProps) {
  const [scope, setScope] = useState(edit.scope);
  const { base } = edit;
  const { name } = open.project;
  const common = useCommon(open, base);
  return (
    <View style={styles.content}>
      <View role="radiogroup" aria-label="What you compose is for">
        <Heading>What you compose is for</Heading>
        {ORDER.map((one) => (
          <ScopeChoice key={one} scope={one} hint={scopeHint(one, base.own, name)} isOn={scope === one} onPress={() => setScope(one)} />
        ))}
      </View>
      {replacesUnreadable({ ...edit, scope }) ? (
        <Text style={styles.warning} role="alert" aria-live="polite">
          {UNREADABLE[scope]}
        </Text>
      ) : null}
      <PrimaryButton label="Continue" disabled={common.isBusy} onPress={() => onChosen(scope)} />
      {base.own ? (
        <Pressable onPress={common.ask} disabled={common.isBusy} style={({ pressed }) => [styles.common, pressed && styles.pressed]} accessibilityRole="button" aria-busy={common.isBusy}>
          <Text style={styles.commonText}>Use the common overview</Text>
          <Text style={styles.hint}>Removes the Overview of {name}.</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type AskedProps = ScopeProps & { onClose: () => void };

/** Which projects the Overview that is composed is for: asked from the bar, and on a computer at the start too. */
export function ScopeSheet({ visible, onClose, ...scope }: AskedProps & { visible: boolean }) {
  return (
    <Sheet visible={visible} title="Edit overview" onClose={onClose}>
      {visible ? <Scope {...scope} /> : null}
    </Sheet>
  );
}

/**
 * The same at the start on a phone, in the place of the widgets and not in a sheet: the edit is asked for in the menu of the
 * project, and an iPhone does not show a sheet that comes while another one goes.
 */
export function ScopePage({ onClose, ...scope }: AskedProps) {
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title} accessibilityRole="header">
        Edit overview
      </Text>
      <Scope {...scope} />
      <Pressable onPress={onClose} style={({ pressed }) => [styles.cancel, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingVertical: spacing.xl },
  title: { color: colors.text, fontSize: 17, fontWeight: '600', paddingHorizontal: spacing.xl, paddingBottom: spacing.md },
  cancel: { minHeight: TOUCH, alignItems: 'center', justifyContent: 'center', marginHorizontal: spacing.xl },
  cancelText: { color: colors.textDim, fontSize: 16 },
  content: { paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  scope: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: TOUCH, paddingVertical: spacing.sm },
  words: { flex: 1 },
  name: { color: colors.text, fontSize: 16 },
  hint: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginTop: 2 },
  warning: { color: colors.attention, fontSize: 13, lineHeight: 18, marginTop: spacing.sm },
  common: { minHeight: TOUCH, justifyContent: 'center', paddingVertical: spacing.sm, marginTop: spacing.sm },
  commonText: { color: colors.danger, fontSize: 15 },
  pressed: { opacity: 0.6 },
});
