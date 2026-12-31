// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Sheet } from '@/components/Sheet';
import { TextPrompt } from '@/components/TextPrompt';
import { COMPUTER } from '@/settings/rows';
import { useConnection } from '@/store/connection';
import { placeOf, type SavedDesktop } from '@/store/desktops';
import { forgetComputer, switchComputer } from '@/store/switch-computer';
import { colors, spacing } from '@/theme';
import { DEVICE } from '@/shell/words';

// iOS cannot show an alert or a dialog while the sheet is still sliding away.
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;

/** Asks, then forgets a computer; what is paired there stays until it is removed there too. */
export function confirmForget(desktop: SavedDesktop) {
  Alert.alert(`Forget ${desktop.name}?`, `This ${DEVICE} deletes its key for that computer. To be sure it can never connect again, also remove it in Axiboard on the computer (right-click the Mobile app access switch, then Phones and port; in Axiboard Server, Phone access, then x on the device).`, [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Forget',
      style: 'destructive',
      onPress: () => {
        forgetComputer(desktop.deviceId).catch(() => {});
      },
    },
  ]);
}

/**
 * The paired computers, the one in use with what its connection is doing: a tap
 * uses another, the ⋯ (or a long press) renames or forgets one.
 */
export function Computers({ status }: { status: string }) {
  const desktops = useConnection((s) => s.desktops);
  const current = useConnection((s) => s.desktop?.deviceId);
  const online = useConnection((s) => s.status.state === 'online');
  const rename = useConnection((s) => s.rename);
  const [menu, setMenu] = useState<SavedDesktop | null>(null);
  const [renaming, setRenaming] = useState<SavedDesktop | null>(null);
  const after = (run: () => void) => () => {
    setTimeout(run, AFTER_SHEET_MS);
  };
  return (
    <View style={styles.card}>
      {desktops.map((desktop, index) => {
        const used = desktop.deviceId === current;
        return (
          <View key={desktop.deviceId} style={[styles.row, index > 0 && styles.divided]}>
            <Pressable
              onPress={() => {
                if (!used) switchComputer(desktop.deviceId).catch(() => {});
              }}
              onLongPress={() => setMenu(desktop)}
              style={({ pressed }) => [styles.computer, pressed && !used && styles.pressed]}
              accessibilityRole="radio"
              accessibilityState={{ checked: used }}
              accessibilityLabel={`${desktop.name}, ${used ? status : placeOf(desktop)}`}
            >
              <View style={styles.title}>
                <View style={[styles.dot, { backgroundColor: used && online ? colors.running : colors.textFaint }]} />
                <Text style={[styles.name, used && styles.nameUsed]} numberOfLines={1}>
                  {desktop.name}
                </Text>
              </View>
              <Text style={styles.status}>{used ? status : placeOf(desktop)}</Text>
            </Pressable>
            <Pressable onPress={() => setMenu(desktop)} hitSlop={8} style={styles.more} accessibilityRole="button" accessibilityLabel={`Actions for ${desktop.name}`}>
              <Ionicons name="ellipsis-horizontal" size={18} color={colors.textDim} />
            </Pressable>
          </View>
        );
      })}
      <Sheet
        visible={!!menu}
        title={menu ? `${menu.name} · ${placeOf(menu)}` : undefined}
        options={
          menu
            ? [
                ...(menu.deviceId === current
                  ? []
                  : [
                      {
                        label: 'Use this computer',
                        onPress: after(() => {
                          switchComputer(menu.deviceId).catch(() => {});
                        }),
                      },
                    ]),
                { label: 'Rename…', hint: `On this ${DEVICE} only`, onPress: after(() => setRenaming(menu)) },
                { label: COMPUTER.forget, destructive: true, onPress: after(() => confirmForget(menu)) },
              ]
            : []
        }
        onClose={() => setMenu(null)}
      />
      <TextPrompt
        visible={!!renaming}
        title="Rename the computer"
        message={`The name shows on this ${DEVICE} only.`}
        initialValue={renaming?.name ?? ''}
        canSubmit={(value) => !!value.trim()}
        onSubmit={(value) => {
          if (renaming) rename(renaming.deviceId, value).catch(() => {});
        }}
        onClose={() => setRenaming(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  computer: { flex: 1, minWidth: 0, gap: 3, padding: spacing.md },
  pressed: { opacity: 0.7 },
  title: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { color: colors.text, fontSize: 17, flexShrink: 1 },
  nameUsed: { fontSize: 17, fontWeight: '600' },
  status: { color: colors.textDim, fontSize: 13 },
  more: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
});
