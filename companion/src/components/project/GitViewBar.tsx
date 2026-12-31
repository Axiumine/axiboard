// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useRevealActive } from '@/components/useRevealActive';
import { actionStyles as s } from '@/components/actions/parts';
import type { GitView } from '@/projects/tabs';
import { colors, spacing } from '@/theme';
import { noForgeText } from '@axiboard/shared/git-views';

// How much of the next view shows past the open one.
const PEEK = 32;

/** The bar of the Git tab's views: the ones the shown repository has, in a row that scrolls sideways. */
export function GitViewBar({ views, active, onChange, bare = false }: { views: readonly { key: GitView; label: string }[]; active: GitView; onChange: (view: GitView) => void; bare?: boolean }) {
  const { onBarLayout, onTabLayout, scroll } = useRevealActive(active, PEEK);
  return (
    <View style={bare ? styles.bare : styles.bar}>
      <View style={styles.box} onLayout={onBarLayout}>
        <ScrollView {...scroll} accessibilityRole="tablist" accessibilityLabel="Git view" keyboardShouldPersistTaps="handled">
          {views.map(({ key, label }) => {
            const on = key === active;
            return (
              <Pressable key={key} onPress={() => onChange(key)} onLayout={onTabLayout(key)} style={[styles.option, on && styles.optionOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                <Text style={[styles.text, on && styles.textOn]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

/**
 * Why the shown repository has no view of GitHub or GitLab, and how a server of one's own gets GitLab's. `why` takes the
 * place of the command where the computer cannot run it.
 */
export function NoForge({ hosts, why, reading, onRead }: { hosts: readonly string[]; why?: string | null; reading: boolean; onRead: () => void }) {
  const said = noForgeText(hosts);
  const { text, command } = why ? { text: `${hosts.join(', ')}: not a server known as GitHub or GitLab. ${why}`, command: null } : said;
  return (
    <View style={styles.note}>
      <Text style={[s.faint, styles.noteText]}>
        {text}
        {command ? (
          <Text style={s.mono} selectable>
            {' '}
            {command}
          </Text>
        ) : null}
      </Text>
      <Pressable onPress={onRead} disabled={reading} hitSlop={8} accessibilityRole="button">
        <Text style={s.link}>{reading ? 'Reading…' : 'Read again'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border, flexDirection: 'row' },
  // On a computer: a part of the row of the commands, or a row of its own with nothing under it.
  bare: { flexDirection: 'row', flexShrink: 1, maxWidth: '100%' },
  box: { flexShrink: 1, height: 36, backgroundColor: colors.background, borderRadius: 10, padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, overflow: 'hidden' },
  option: { alignItems: 'center', justifyContent: 'center', borderRadius: 6, paddingHorizontal: spacing.md },
  optionOn: { backgroundColor: 'rgba(122,132,255,0.16)' },
  text: { color: colors.textDim, fontSize: 13, fontWeight: '600' },
  textOn: { color: '#e4e4fa' },
  note: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  noteText: { flex: 1 },
});
