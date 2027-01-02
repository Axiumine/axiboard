// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';

import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { HEIGHTS, useCardScale } from '@/overview/fit';
import { colors, spacing } from '@/theme';
import { createDrafts } from '@axiboard/shared/overview/drafts';
import { useRunning, type RunAction } from './parts';

const drafts = createDrafts();

/** The name of the widget's field: its project and its id. */
export const FieldName = createContext('');

type TodoFieldProps = {
  placeholder?: string;
  onAction: RunAction;
  /** For a field that comes in place of something else, and opens the keyboard: the todo was added, or given up. */
  onLeave?: () => void;
};

/**
 * The field for a new todo: Enter adds it, and the text stays when it could not be added. What is being written in it
 * outlives the field, which goes with its tab. It can be written in while a todo is added, or the keyboard would close.
 */
export function TodoField({ placeholder = 'Add a todo', onAction, onLeave }: TodoFieldProps) {
  const { font } = useCardScale();
  const name = useContext(FieldName);
  const text = useSyncExternalStore(
    drafts.subscribe,
    () => drafts.read(name),
    () => '',
  );
  const [isRunning, run] = useRunning();
  const added = () => {
    drafts.sent(name, text);
    // What was written meanwhile is another one.
    if (!drafts.read(name)) onLeave?.();
  };
  const add = () => {
    const wanted = text.trim();
    if (wanted)
      run(async () => {
        if (await onAction({ op: 'add-todo', text: wanted }, {})) added();
      });
  };
  return (
    <View style={styles.box}>
      <VoiceInput
        style={[styles.field, { fontSize: font(15) }]}
        allowFontScaling={false}
        value={text}
        onChangeText={(next) => drafts.write(name, next)}
        onSubmitEditing={add}
        returnKeyType="done"
        // Not submitBehavior, which react-native-web does not know: Enter would leave the field there.
        blurOnSubmit={false}
        placeholder={placeholder}
        placeholderTextColor={colors.textFaint}
        accessibilityLabel="Add a todo"
        aria-busy={isRunning}
        autoFocus={!!onLeave}
        onBlur={() => {
          if (!text.trim()) onLeave?.();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: HEIGHTS.field, justifyContent: 'flex-end' },
  field: { height: 48, paddingVertical: 0, paddingHorizontal: spacing.md, borderRadius: 6, color: colors.text, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
});
