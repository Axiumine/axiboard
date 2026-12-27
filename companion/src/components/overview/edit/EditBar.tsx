// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import { cancelEdit } from '@/overview/edit/leave';
import { saveAndClose, type OpenEdit } from '@/overview/edit/open-edits';
import { chrome, colors, spacing } from '@/theme';
import type { EditState } from '@axiboard/shared/overview/edit-store';
import { SCOPES } from '@axiboard/shared/overview/edit-words';
import { Tool } from './controls';

type EditBarProps = {
  open: OpenEdit;
  state: EditState;
  /** All in one line. */
  isWide: boolean;
  /** Opens the choice of the projects. */
  onScope: () => void;
  onAdd: () => void;
};

/** Over an Overview that is composed: which projects it is for, undo and redo, the catalogue, and how the edit ends. */
export function EditBar({ open, state, isWide, onScope, onAdd }: EditBarProps) {
  const { store } = open;
  const {
    edit: { scope, past, future },
    isSaving,
    error,
  } = state;
  const scopeTool = <Tool label={SCOPES[scope]} after="chevron-down" hint="Which projects this Overview is for" onPress={onScope} />;
  const end = (
    <>
      <Tool label="Cancel" onPress={() => cancelEdit(open)} />
      {/* Pressed twice it saves once. */}
      <Tool
        label={isSaving ? 'Saving…' : 'Done'}
        isMain
        isBusy={isSaving}
        onPress={() => {
          void saveAndClose(open);
        }}
      />
    </>
  );
  const tools = (
    <>
      <Tool label="Undo" icon="arrow-undo-outline" iconOnly isOff={!past.length || isSaving} onPress={() => store.undo()} />
      <Tool label="Redo" icon="arrow-redo-outline" iconOnly isOff={!future.length || isSaving} onPress={() => store.redo()} />
      <Tool label="Add widgets" icon="add" isOff={isSaving} onPress={onAdd} />
    </>
  );
  return (
    <View style={styles.bar}>
      {isWide ? (
        <View style={styles.line}>
          <Text style={styles.title} accessibilityRole="header">
            Edit overview
          </Text>
          {scopeTool}
          {tools}
          <View style={styles.space} />
          {end}
        </View>
      ) : (
        <>
          <View style={styles.line}>
            {scopeTool}
            <View style={styles.space} />
            {end}
          </View>
          <View style={styles.line}>{tools}</View>
        </>
      )}
      {error === null ? null : (
        <Text style={styles.error} role="alert" aria-live="assertive">
          It could not be saved: {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: chrome.header.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { color: colors.text, fontSize: 15, fontWeight: '600', marginEnd: spacing.sm },
  space: { flex: 1 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
});
