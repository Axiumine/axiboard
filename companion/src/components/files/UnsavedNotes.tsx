// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { DiffBody } from '@/components/git/DiffBody';
import type { Conflict, Unsaved } from '@/files/drafts/useUnsaved';
import { lineDiff } from '@/git/history';
import { colors, spacing } from '@/theme';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });

const WORDS = {
  disk: { title: 'This file changed on the computer, and you have text that is not saved.', theirs: 'Reload', hint: 'Reload shows the file as it is on the computer, and your text is lost.' },
  draft: { title: 'This file has other text that is not saved, typed on the computer or on another device.', theirs: 'Use that one', hint: 'The text you do not keep is lost.' },
} as const;

const textOf = (conflict: Conflict): string => (conflict.kind === 'disk' ? conflict.disk.text : conflict.draft.content);

function Choice({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

/** What the other text has and this one has not, and the other way round. */
function Compared({ other, mine, name }: { other: string; mine: string; name: string }) {
  const lines = useMemo(() => lineDiff(other, mine), [other, mine]);
  return <ScrollView style={styles.compared}>{lines.length ? <DiffBody lines={lines} filename={name} style={styles.line} contentStyle={styles.content} /> : <Text style={styles.text}>No differences.</Text>}</ScrollView>;
}

/**
 * Over the text of a file: which of two texts stays, when there are two, and what else there is to know of the one that is
 * not saved. Nothing is replaced before a choice is made here.
 */
export function UnsavedNotes({ unsaved, name, isGone = false }: { unsaved: Unsaved; name: string; isGone?: boolean }) {
  const { conflict, problem, isElsewhere, settle } = unsaved;
  const [isComparing, setComparing] = useState(false);
  const choose = (isMine: boolean) => {
    setComparing(false);
    void settle(isMine);
  };
  const words = conflict && WORDS[conflict.kind];
  return (
    <>
      {words ? (
        <View style={styles.bar} accessibilityRole="alert">
          <Text style={styles.text}>{words.title}</Text>
          <Text style={styles.hint}>{words.hint}</Text>
          <View style={styles.buttons}>
            <Choice label={isComparing ? 'Back to the text' : 'Compare'} onPress={() => setComparing(!isComparing)} />
            <Choice label={words.theirs} onPress={() => choose(false)} />
            <Choice label="Keep mine" onPress={() => choose(true)} />
          </View>
        </View>
      ) : null}
      {problem ? <Text style={[styles.note, styles.problem]}>{`No copy of your text could be kept (${problem}). Save the file.`}</Text> : null}
      {isGone ? <Text style={styles.note}>The file is no longer on the computer. This is the text that was not saved: Save makes the file again.</Text> : null}
      {isElsewhere ? <Text style={styles.note}>This file has text that is not saved, typed elsewhere. Edit shows it.</Text> : null}
      {conflict && isComparing ? <Compared other={textOf(conflict)} mine={unsaved.unsaved() ?? ''} name={name} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  text: { color: colors.text, fontSize: 14 },
  hint: { color: colors.textDim, fontSize: 12 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  button: { minHeight: 36, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
  pressed: { backgroundColor: colors.raised },
  buttonText: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  note: { color: colors.textDim, fontSize: 13, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  problem: { color: colors.attention },
  // Takes the room of the editor, which stays loaded under it with the text and its history.
  compared: { flexGrow: 1000, flexShrink: 1, flexBasis: 0, backgroundColor: colors.background },
  content: { paddingVertical: spacing.md },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.md },
});
