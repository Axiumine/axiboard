// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Export, Import and Learn show of texts: a long text in a box that scrolls, the files of an agent's folder, each
// closed until it is opened, and a list of lines under a title.

import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState } from 'react';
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

/** A line that opens what is under it. */
export function Fold({ title, mono, text }: { title: string; mono?: boolean; text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setOpen(!open)} style={styles.fold} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.textDim} />
        <Text style={[styles.foldTitle, mono && styles.mono]}>{title}</Text>
      </Pressable>
      {open ? <TextBlock text={text} /> : null}
    </View>
  );
}

export function PackageFiles({ files }: { files: readonly AgentPackageFile[] }) {
  return (
    <View>
      {files.map((file) => (
        <Fold key={file.path} title={file.path} text={file.text} mono />
      ))}
    </View>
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
  lines: { gap: spacing.xs },
  line: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  warning: { color: colors.attention },
});
