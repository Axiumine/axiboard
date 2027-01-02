// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { NotificationCenter } from '@/components/notifications/NotificationCenter';
import { useCanSend } from '@/components/notifications/NotificationDialogs';
import { useWindowHeight } from '@/layout/size';
import { useCenterDialogs } from '@/notifications/dialogs';
import { chrome, colors, spacing } from '@/theme';
import { openWindow, useCanOpenWindows } from '@/windows/open';

import { TAIL, bubbleBeside, bubblePlace, type Area } from './bubble-place';
import { STATUS_BAR_HEIGHT } from './look';

const TAIL_WIDTH = 22;
/** One surface with the tabs of the boxes. */
const SHEET = chrome.pageTabs.background;

/**
 * The notification center on a computer, as the desktop opens it: a speech
 * bubble out of the bell in the strip, over the sidebar, as tall as its list.
 * A click elsewhere, its X, Escape or a session opened from it close it; its
 * button opens it in a window of its own, which stays. Send opens its dialog in
 * the bubble's place. `beside`: how wide it is beside the column of a compact sidebar.
 */
export function NotificationsBubble({ bell, strip, beside, onClose }: { bell: Area; strip: Area; beside?: number; onClose: () => void }) {
  const height = useWindowHeight();
  const canPopOut = useCanOpenWindows();
  const canSend = useCanSend();
  const send = () => {
    onClose();
    useCenterDialogs.getState().openSend();
  };
  const bottom = height - STATUS_BAR_HEIGHT;
  const { tail, ...place } = beside ? bubbleBeside(bell, strip, beside, bottom) : bubblePlace(bell, strip, bottom);
  const popOut = () => {
    openWindow({ kind: 'notifications' });
    onClose();
  };
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Pressable style={styles.outside} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.bubble, place]} role="dialog" accessibilityLabel="Notifications">
        <View style={styles.sheet}>
          <View style={styles.head}>
            <Text style={styles.title}>Notifications</Text>
            {canSend ? (
              <Pressable style={({ pressed }) => [styles.send, pressed && styles.pressed]} onPress={send} accessibilityRole="button" accessibilityLabel="Send a text or files to your devices">
                <Ionicons name="paper-plane-outline" size={15} color={colors.textDim} />
                <Text style={styles.sendText}>Send</Text>
              </Pressable>
            ) : null}
            {canPopOut ? <HeadButton icon="open-outline" label="Open Notifications in a window" onPress={popOut} /> : null}
            <HeadButton icon="close" label="Close" onPress={onClose} />
          </View>
          <NotificationCenter fitted onOpened={onClose} />
        </View>
        {/* Over the sheet's top border, which it opens. */}
        <Svg width={TAIL_WIDTH} height={TAIL + 1} viewBox="0 0 22 11" style={[styles.tail, beside ? [styles.onSide, { top: tail - (TAIL + 1) / 2 }] : { top: -TAIL, left: tail - TAIL_WIDTH / 2 }]}>
          <Path d="M0 11 11 1 22 11" fill={SHEET} stroke={colors.border} strokeWidth={1} strokeLinejoin="round" />
        </Svg>
      </View>
    </Modal>
  );
}

function HeadButton({ icon, label, onPress }: { icon: 'open-outline' | 'close'; label: string; onPress: () => void }) {
  return (
    <Pressable style={({ pressed }) => [styles.headButton, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={17} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  outside: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  bubble: { position: 'absolute' },
  sheet: {
    flexShrink: 1,
    minHeight: 0,
    backgroundColor: SHEET,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
    overflow: 'hidden',
  },
  tail: { position: 'absolute' },
  // Turned about its middle: it ends on the sheet's left border.
  onSide: { left: 1 - (TAIL_WIDTH + TAIL + 1) / 2, transform: [{ rotate: '-90deg' }] },
  head: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, paddingRight: spacing.sm, paddingTop: spacing.sm },
  title: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  send: { height: 34, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.sm },
  sendText: { color: colors.textDim, fontSize: 14, fontWeight: '600' },
  headButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
