// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, MONO } from '@/components/form';
import { readLogAgain, useComputerLog } from '@/installation/log';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

function Button({ label, disabled = false, onPress }: { label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.button, disabled && styles.off]} accessibilityRole="button" accessibilityState={{ disabled }}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

/** The log of Axiboard on the computer: its end first, and what was written before it a piece at a time. */
export default function ComputerLogScreen() {
  const name = useConnection((s) => s.desktop?.name ?? 'the computer');
  const { pieces, error, isFetching, isFetchingNextPage, hasNextPage, fetchNextPage } = useComputerLog();
  const [copied, setCopied] = useState('');
  const text = pieces?.map((piece) => piece.text).join('') ?? '';
  const copy = () => void Clipboard.setStringAsync(text).then(() => setCopied(text));
  return (
    <View style={styles.screen}>
      <View style={styles.bar}>
        <Text style={styles.name} numberOfLines={1}>{`Axiboard on ${name}`}</Text>
        <Button label={copied !== '' && copied === text ? 'Copied' : 'Copy'} disabled={text === ''} onPress={copy} />
        <Button label="Read again" disabled={isFetching} onPress={readLogAgain} />
      </View>
      <ScrollView style={styles.log} contentContainerStyle={styles.content}>
        {hasNextPage ? <Button label={isFetchingNextPage ? 'Reading…' : 'Show what is before'} disabled={isFetching} onPress={() => void fetchNextPage()} /> : null}
        <ErrorText>{error?.message}</ErrorText>
        {!pieces && isFetching ? <ActivityIndicator color={colors.accent} /> : null}
        {pieces && text === '' ? <Text style={styles.empty}>Nothing is written in it yet.</Text> : null}
        {pieces?.map((piece) => (
          <Text key={piece.from} style={styles.text} selectable>
            {piece.text}
          </Text>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  name: { flex: 1, minWidth: 0, color: colors.textDim, fontSize: 13 },
  log: { flex: 1 },
  content: { padding: spacing.md },
  text: { color: colors.text, fontFamily: MONO, fontSize: 12, lineHeight: 17 },
  empty: { color: colors.textFaint, fontSize: 15, textAlign: 'center', padding: spacing.xl },
  button: { minHeight: 44, justifyContent: 'center' },
  link: { color: colors.accent, fontSize: 15 },
  off: { opacity: 0.5 },
});
