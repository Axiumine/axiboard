// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One conflicting file: what git says of it, each conflict with the lines of the two branches, and the choices made for
// it when it is resolved by hand.
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Field } from '@/components/form';
import { LINE_STYLES, mono } from '@/components/git/diff-style';
import { colors, spacing } from '@/theme';
import { blockKey, CONFLICT_NOTES, editOf, sideLabels } from '@axiboard/shared/pull-conflicts';
import type { BlockChoice, ConflictBlock, ConflictFile } from '@axiboard/shared/remote/dto-conflicts';

/** The choices made so far, and how to make one. */
export type Hand = { drafts: ReadonlyMap<string, BlockChoice>; choose: (key: string, choice: BlockChoice) => void };

type Props = { file: ConflictFile; base: string; /** "2 of 5", when there are more. */ place: string; onPrevious?: () => void; onNext?: () => void; hand: Hand | null };

export function ConflictFileView({ file, base, place, onPrevious, onNext, hand }: Props) {
  return (
    <>
      <View style={styles.bar}>
        {onPrevious ? <Arrow icon="chevron-back" label="Previous file" onPress={onPrevious} /> : null}
        <View style={styles.title}>
          <Text style={styles.path}>{file.path}</Text>
          {place ? <Text style={styles.note}>{place}</Text> : null}
        </View>
        {onNext ? <Arrow icon="chevron-forward" label="Next file" onPress={onNext} /> : null}
      </View>
      {file.messages.map((message) => (
        <Text key={message} style={styles.note}>
          {message}
        </Text>
      ))}
      {file.note ? <Text style={styles.note}>{CONFLICT_NOTES[file.note]}</Text> : null}
      {file.blocks.map((block, at) => (
        <View key={`${file.path}:${block.line}`} style={styles.conflict}>
          <Block block={block} base={base} />
          {hand && file.resolve === 'blocks' ? <BlockChoices id={blockKey(file.path, at)} block={block} base={base} isEditable={file.editable === true} hand={hand} /> : null}
        </View>
      ))}
      {file.cut ? <Text style={styles.note}>Not every conflict of this file is shown.</Text> : null}
      {hand ? <WholeFile file={file} base={base} hand={hand} /> : null}
    </>
  );
}

function Arrow({ icon, label, onPress }: { icon: 'chevron-back' | 'chevron-forward'; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.arrow, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </Pressable>
  );
}

/** What of a file is chosen as a whole, or why nothing can be. */
function WholeFile({ file, base, hand }: { file: ConflictFile; base: string; hand: Hand }) {
  if (file.resolve === 'blocks') return null;
  if (!file.resolve) return <Text style={styles.note}>This conflict cannot be resolved here: use an agent.</Text>;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={`Choice for ${file.path}`}>
      {sideLabels(file, base).map(([side, label]) => (
        <Radio key={side} label={label} isOn={hand.drafts.get(file.path) === side} onPress={() => hand.choose(file.path, side)} />
      ))}
    </View>
  );
}

function BlockChoices({ id, block, base, isEditable, hand }: { id: string; block: ConflictBlock; base: string; isEditable: boolean; hand: Hand }) {
  const chosen = hand.drafts.get(id);
  const typed = typeof chosen === 'object' ? chosen.text : null;
  const sides = [
    [base, 'ours'],
    ['This branch', 'theirs'],
    ['Both', 'both'],
  ] as const;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={`Conflict at line ${block.line}`}>
      <View style={styles.choices}>
        {sides.map(([label, value]) => (
          <Radio key={value} label={label} isOn={chosen === value} onPress={() => hand.choose(id, value)} />
        ))}
        {/* A file that is not UTF-8, or has a carriage return, takes no typed text: a field would change it. */}
        <Radio label="Edit" isOn={typed !== null} isOff={!isEditable} onPress={() => typed === null && hand.choose(id, { text: editOf(block) })} />
      </View>
      {typed === null ? null : <Field mono value={typed} onChangeText={(text) => hand.choose(id, { text })} multiline autoCapitalize="none" autoCorrect={false} spellCheck={false} style={styles.edit} accessibilityLabel={`Text for the conflict at line ${block.line}`} />}
    </View>
  );
}

function Radio({ label, isOn, isOff = false, onPress }: { label: string; isOn: boolean; isOff?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={isOff} style={[styles.radio, isOff && styles.off]} accessibilityRole="radio" accessibilityState={{ checked: isOn, disabled: isOff }}>
      <Ionicons name={isOn ? 'radio-button-on' : 'radio-button-off'} size={18} color={isOn ? colors.accent : colors.textDim} />
      <Text style={styles.radioText}>{label}</Text>
    </Pressable>
  );
}

function Block({ block, base }: { block: ConflictBlock; base: string }) {
  const lines = (list: readonly string[], tone: object | null, key: string) =>
    list.map((line, i) => (
      <Text key={`${key}${i}`} style={[styles.line, tone]}>
        {line || ' '}
      </Text>
    ));
  return (
    <View style={styles.block}>
      <Text style={[styles.line, LINE_STYLES.hunk]}>{`Line ${block.line}`}</Text>
      <ScrollView horizontal>
        <View>
          {lines(block.before, null, 'before')}
          <Text style={styles.side}>{base}</Text>
          {lines(block.ours, LINE_STYLES.del, 'ours')}
          {block.base ? <Text style={styles.side}>Common ancestor</Text> : null}
          {lines(block.base ?? [], null, 'base')}
          <Text style={styles.side}>This branch</Text>
          {lines(block.theirs, LINE_STYLES.add, 'theirs')}
          <Text style={styles.side}>End of the conflict</Text>
          {lines(block.after, null, 'after')}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, minWidth: 0 },
  path: { color: colors.text, fontSize: 13, fontFamily: mono },
  note: { color: colors.textDim, fontSize: 12, lineHeight: 17 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  conflict: { gap: spacing.sm },
  block: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  line: { color: colors.text, fontFamily: mono, fontSize: 12, lineHeight: 17, paddingHorizontal: spacing.sm },
  side: { color: colors.textDim, fontSize: 12, fontWeight: '700', paddingHorizontal: spacing.sm, paddingTop: spacing.xs },
  choices: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md },
  radio: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 42, maxWidth: '100%' },
  radioText: { color: colors.text, fontSize: 15, flexShrink: 1 },
  edit: { minHeight: 90 },
  pressed: { backgroundColor: colors.raised },
  off: { opacity: 0.4 },
});
