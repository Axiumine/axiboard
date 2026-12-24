// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { HEIGHTS, useCardScale } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import { useRunning, type RunAction } from './parts';

type TodoFieldProps = {
  onAction: RunAction;
  /** For a field that comes in place of something else, and opens the keyboard: the todo was added, or given up. */
  onLeave?: () => void;
};

/** The field for a new todo: Enter adds it, and the text stays when it could not be added. */
export function TodoField({ onAction, onLeave }: TodoFieldProps) {
  const { font } = useCardScale();
  const [text, setText] = useState('');
  const [isRunning, run] = useRunning();
  const added = () => {
    setText('');
    onLeave?.();
  };
  const add = () => {
    const wanted = text.trim();
    if (wanted) run(async () => { if (await onAction({ op: 'add-todo', text: wanted }, {})) added(); });
  };
  return (
    <View style={styles.box}>
      <TextInput
        style={[styles.field, { fontSize: font(15) }, isRunning && styles.running]}
        allowFontScaling={false}
        value={text}
        onChangeText={setText}
        onSubmitEditing={add}
        editable={!isRunning}
        returnKeyType="done"
        submitBehavior="submit"
        placeholder="Add a todo"
        placeholderTextColor={colors.textFaint}
        accessibilityLabel="Add a todo"
        aria-busy={isRunning}
        autoFocus={!!onLeave}
        onBlur={() => { if (!text.trim()) onLeave?.(); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: HEIGHTS.field, justifyContent: 'flex-end' },
  field: { height: 48, paddingVertical: 0, paddingHorizontal: spacing.md, borderRadius: 8, color: colors.text, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  running: { opacity: 0.55 },
});
