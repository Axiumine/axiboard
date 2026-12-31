// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Export, Import and Learn show of texts: a long text in a box that scrolls, the files of an agent's folder, each
// closed until it is opened, and a list of lines under a title.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Label, MONO } from '@/components/form';
import type { AgentPackageFile } from '@axiboard/shared/remote/dto-agents-package';
import { colors, spacing } from '@/theme';

const PIECE = 4000;

/** Cut at line ends: Android leaves a very long single text blank. */
function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  let piece: string[] = [];
  let length = 0;
  for (const line of text.split('\n')) {
    piece.push(line);
    length += line.length + 1;
    if (length < PIECE) continue;
    pieces.push(piece.join('\n'));
    piece = [];
    length = 0;
  }
  if (piece.length) pieces.push(piece.join('\n'));
  return pieces;
}

export function TextBlock({ text }: { text: string }) {
  const pieces = useMemo(() => piecesOf(text), [text]);
  return (
    <ScrollView style={styles.block} contentContainerStyle={styles.blockContent} nestedScrollEnabled>
      {pieces.map((piece, at) => (
        <Text key={at} style={styles.text} selectable>
          {piece}
        </Text>
      ))}
    </ScrollView>
  );
}

/** A line that opens what is under it, drawn only while it is open. */
export function Fold({ title, mono, children }: { title: string; mono?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} style={styles.fold} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textDim} />
        <Text style={[styles.foldTitle, mono && styles.mono]}>{title}</Text>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export function PackageFiles({ files }: { files: readonly AgentPackageFile[] }) {
  return (
    <View>
      {files.map((file) => (
        <Fold key={file.path} title={file.path} mono>
          <TextBlock text={file.text} />
        </Fold>
      ))}
    </View>
  );
}

/** One of two or more choices, with what it means. */
export function RadioRow({ title, note, selected, disabled, onPress }: { title: string; note: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.radio, disabled && styles.off]} accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{ selected, disabled: !!disabled }}>
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? colors.accent : colors.textDim} />
      <View style={styles.radioWords}>
        <Text style={styles.radioTitle}>{title}</Text>
        <Text style={styles.line}>{note}</Text>
      </View>
    </Pressable>
  );
}

export function PackageLines({ title, lines, isWarning = false }: { title: string; lines: readonly string[]; isWarning?: boolean }) {
  if (!lines.length) return null;
  return (
    <View style={styles.lines}>
      <Label>{title}</Label>
      {lines.map((line, at) => (
        <Text key={`${at}:${line}`} style={[styles.line, isWarning && styles.warning]}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { maxHeight: 320, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  blockContent: { padding: spacing.md },
  text: { color: colors.textDim, fontFamily: MONO, fontSize: 12, lineHeight: 17 },
  fold: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  foldTitle: { flex: 1, color: colors.text, fontSize: 14 },
  mono: { fontFamily: MONO, fontSize: 12.5 },
  radio: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.xs },
  radioWords: { flex: 1, gap: 2 },
  radioTitle: { color: colors.text, fontSize: 15 },
  off: { opacity: 0.5 },
  lines: { gap: spacing.xs },
  line: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  warning: { color: colors.attention },
});
