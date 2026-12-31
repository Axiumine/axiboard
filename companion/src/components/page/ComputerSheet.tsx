// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer in use: its state and network, its Task Manager and Stats, Send, and the other computers.
import { router } from 'expo-router';
import { Platform, StyleSheet, Text, View } from 'react-native';

import { useCanSend } from '@/components/notifications/NotificationDialogs';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { useCenterDialogs } from '@/notifications/dialogs';
import { COMPUTER } from '@/settings/rows';
import { useCapability, useConnection } from '@/store/connection';
import { placeOf, type SavedDesktop } from '@/store/desktops';
import { switchComputer } from '@/store/switch-computer';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import { colors, spacing } from '@/theme';

// iOS cannot show an alert while the sheet is still sliding away.
const AFTER_SHEET_MS = Platform.OS === 'ios' ? 450 : 0;

function otherComputers(desktops: readonly SavedDesktop[], inUse: string | undefined): SheetOption[] {
  return desktops
    .filter((d) => d.deviceId !== inUse)
    .map((d) => ({
      label: d.name,
      hint: `Switch to it, ${placeOf(d)}`,
      onPress: () => {
        setTimeout(() => {
          switchComputer(d.deviceId).catch(() => {});
        }, AFTER_SHEET_MS);
      },
    }));
}

export function ComputerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const desktops = useConnection((s) => s.desktops);
  const desktop = useConnection((s) => s.desktop);
  const online = useConnection((s) => s.status.state === 'online');
  const hasTasks = useCapability('get-process-usage');
  const canSend = useCanSend();
  const memory = useTabNumbers().processes;
  const openSend = useCenterDialogs((s) => s.openSend);
  if (!desktop) return null;
  const options: SheetOption[] = [
    ...(hasTasks ? [{ label: 'Task Manager', hint: memory ? `Memory and sessions, ${memory} in use` : 'Memory and sessions', onPress: () => router.push('/processes') }] : []),
    { label: 'Stats', hint: 'Tokens, costs and what is left of your plans', onPress: () => router.push('/stats') },
    ...(canSend ? [{ label: 'Send to a device', hint: 'A text or a file', onPress: () => openSend() }] : []),
    ...otherComputers(desktops, desktop.deviceId),
    { label: COMPUTER.add, onPress: () => router.push('/pair') },
  ];
  return (
    <Sheet visible={visible} title={desktop.name} options={options} onClose={onClose} closeLabel="Close">
      <View style={styles.state}>
        <View style={[styles.dot, { backgroundColor: online ? colors.running : colors.danger }]} />
        <Text style={styles.text}>{online ? `Connected, ${placeOf(desktop)}` : `Not connected, ${placeOf(desktop)}`}</Text>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  state: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingBottom: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { color: colors.textDim, fontSize: 13 },
});
