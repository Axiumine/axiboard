// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FileIcon } from '@/components/files/FileIcon';
import { baseName } from '@/files/computer-path';
import { tabId, type Group, type OpenTab } from '@/files/editors/model';
import { chrome, colors, spacing } from '@/theme';

type Props = {
  group: Group;
  /** Whether this strip is the one a file opens in. */
  isFront: boolean;
  isUnsaved: (tab: OpenTab) => boolean;
  onShow: (id: string) => void;
  onClose: (id: string) => void;
  onMenu: (id: string) => void;
};

/** What tells a file from another of the same name: the folder it is in. */
function folderOf(tab: OpenTab, tabs: readonly OpenTab[]): string {
  const name = baseName(tab.path);
  if (!tabs.some((other) => other !== tab && baseName(other.path) === name)) return '';
  return tab.path.split('/').at(-2) ?? baseName(tab.root);
}

/** The files open in a group, as tabs: a tap shows one, a long press (on a computer a right click) has its menu. */
export function EditorTabs({ group, isFront, isUnsaved, onShow, onClose, onMenu }: Props) {
  return (
    <ScrollView horizontal style={styles.strip} showsHorizontalScrollIndicator={false} accessibilityRole="tablist">
      {group.tabs.map((tab) => {
        const id = tabId(tab);
        const isShown = id === group.active;
        const name = baseName(tab.path);
        const folder = folderOf(tab, group.tabs);
        const isKept = isUnsaved(tab);
        return (
          <Pressable
            key={id}
            onPress={() => onShow(id)}
            onLongPress={() => onMenu(id)}
            style={({ pressed }) => [styles.tab, isShown && styles.shown, isShown && isFront && styles.front, pressed && styles.pressed]}
            accessibilityRole="tab"
            accessibilityState={{ selected: isShown }}
            accessibilityLabel={`${name}${isKept ? ', not saved' : ''}`}
          >
            <FileIcon name={name} />
            <Text style={[styles.name, isShown && styles.nameShown]} numberOfLines={1}>
              {name}
              {folder ? <Text style={styles.folder}>{` ${folder}`}</Text> : null}
            </Text>
            <Pressable onPress={() => onClose(id)} hitSlop={8} style={styles.close} accessibilityRole="button" accessibilityLabel={`Close ${name}`}>
              {isKept ? <View style={styles.dot} /> : <Ionicons name="close" size={15} color={colors.textFaint} />}
            </Pressable>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0, flexShrink: 0, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, maxWidth: 240, paddingLeft: spacing.md, paddingRight: 6, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border, borderTopWidth: 2, borderTopColor: 'transparent' },
  shown: { backgroundColor: chrome.list.selected ?? colors.background },
  front: { borderTopColor: colors.accent },
  pressed: { opacity: 0.7 },
  name: { flexShrink: 1, color: colors.textDim, fontSize: 13 },
  nameShown: { color: colors.text },
  folder: { color: colors.textFaint, fontSize: 11 },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.attention },
});
