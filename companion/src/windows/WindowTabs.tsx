// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useProjectVcs } from '@/git/vcs';
import { useMergeQueueSupported } from '@/merge-queue/queries';
import { PROJECT_TABS, vcsTabShown } from '@/projects/tabs';
import { chrome, colors } from '@/theme';
import { WINDOW_TABS, type WindowTab } from './window-spec';

/** The tabs a project's window can show, as its header has them; Sessions when it has any to show. */
export function useWindowTabs(projectId: string, hasSessions: boolean): readonly WindowTab[] {
  const vcs = useProjectVcs(projectId);
  const queue = useMergeQueueSupported();
  return WINDOW_TABS.filter((key) => (key !== 'session' || hasSessions) && (key !== 'queue' || queue) && vcsTabShown(key, vcs));
}

/**
 * The other tabs of a project, in the header of its window: choosing one
 * shows it in this window (the window's native title keeps the tab it was
 * opened with). Sessions when the project has any, Git and
 * Mercurial each when it has a repository of theirs, Queue when the
 * computer offers the merge queue to phones.
 */
export function WindowTabs({ projectId, hasSessions, active, onChange }: { projectId: string; hasSessions: boolean; active: WindowTab; onChange: (tab: WindowTab) => void }) {
  const tabs = useWindowTabs(projectId, hasSessions);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.row} accessibilityRole="tablist">
      {tabs.map((key) => {
        const selected = key === active;
        const label = PROJECT_TABS.find((t) => t.key === key)?.label ?? key;
        return (
          <Pressable key={key} onPress={() => onChange(key)} style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected }}>
            <Text style={[styles.label, selected && styles.labelActive]}>{label}</Text>
            {selected ? <View style={styles.underline} /> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Takes the room the title and the buttons leave, and scrolls when that is little.
  scroll: { flex: 1, alignSelf: 'stretch' },
  row: { alignItems: 'center' },
  tab: { height: 52, paddingHorizontal: 12, justifyContent: 'center' },
  label: { color: chrome.header.tab.inactive, fontSize: 15, fontWeight: '600' },
  labelActive: { color: chrome.header.tab.active },
  underline: { position: 'absolute', left: 8, right: 8, bottom: 0, height: 2, borderRadius: 1, backgroundColor: colors.accent },
});
