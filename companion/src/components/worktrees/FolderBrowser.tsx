// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { request, useConnection } from '@/store/connection';
import { chrome, colors, spacing } from '@/theme';
import { MONO } from '@/components/form';

/**
 * The "Choose…" of the desktop's worktree dialogs: the computer's folders,
 * one level at a time (list-folders, as the folder picker screen reads them),
 * inside a form. `onPick` gets the folder shown, and so does `other`, a second
 * thing to do with it.
 */
export function FolderBrowser({ start, pickLabel, onPick, other }: { start: string | null; pickLabel: string; onPick: (folder: string) => void; other?: { label: string; onPick: (folder: string) => void } }) {
  const online = useConnection((s) => s.status.state === 'online');
  const [path, setPath] = useState<string | null>(start);
  const [hidden, setHidden] = useState(false);
  const listing = useQuery({
    queryKey: hidden ? ['folders', path, true] : ['folders', path],
    queryFn: () => request('list-folders', hidden ? [path, true] : path ? [path] : []),
    enabled: online,
    // No event says that a folder was made, by an export as by anything else: each listing shown is read again.
    staleTime: 0,
  });
  const here = listing.data?.path;
  const rows = [...(listing.data?.parent ? [{ name: '..', path: listing.data.parent }] : []), ...(listing.data?.folders || [])];

  return (
    <View style={styles.box}>
      <Text style={styles.path} numberOfLines={2}>
        {here || ' '}
      </Text>
      {listing.data?.error ? <Text style={styles.error}>{listing.data.error}</Text> : null}
      {/* Scrolls inside the form's own scroll. */}
      <ScrollView style={styles.list} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {listing.isLoading ? <ActivityIndicator style={{ margin: spacing.md }} color={colors.accent} /> : null}
        {rows.map((item) => (
          <Pressable key={item.path} onPress={() => setPath(item.path)} style={({ pressed }) => [styles.row, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name={item.name === '..' ? 'arrow-up' : 'folder-outline'} size={16} color={colors.textDim} />
            <Text style={styles.name} numberOfLines={1}>
              {item.name === '..' ? 'Up' : item.name}
            </Text>
          </Pressable>
        ))}
        {!listing.isLoading && !rows.length && !listing.data?.error ? <Text style={styles.empty}>No folders inside.</Text> : null}
      </ScrollView>
      <View style={styles.footer}>
        <Text style={styles.hiddenLabel}>Hidden folders</Text>
        <Switch value={hidden} onValueChange={setHidden} trackColor={{ true: colors.accent }} accessibilityLabel="Hidden folders" />
        {/* On a narrow screen they go to a line of their own together. */}
        <View style={styles.actions}>
          {other ? (
            <Pressable onPress={() => here && other.onPick(here)} disabled={!here} style={[styles.other, !here && { opacity: 0.5 }]} accessibilityRole="button">
              <Text style={styles.otherText}>{other.label}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => here && onPick(here)} disabled={!here} style={[styles.pick, !here && { opacity: 0.5 }]} accessibilityRole="button">
            <Text style={styles.pickText}>{pickLabel}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, overflow: 'hidden', marginTop: spacing.sm },
  path: { color: colors.textDim, fontSize: 12, fontFamily: MONO, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  error: { color: colors.danger, fontSize: 13, paddingHorizontal: spacing.md },
  list: { maxHeight: 320 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, minHeight: 44, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.raised },
  name: { color: colors.text, fontSize: 15, flex: 1 },
  empty: { color: colors.textFaint, fontSize: 13, padding: spacing.md },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  hiddenLabel: { color: colors.textDim, fontSize: 13 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginLeft: 'auto' },
  other: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  otherText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  pick: { minHeight: 44, justifyContent: 'center', backgroundColor: chrome.button.background, borderRadius: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, ...chrome.button.frame },
  pickText: { color: chrome.button.text, fontSize: 15, fontWeight: '600' },
});
