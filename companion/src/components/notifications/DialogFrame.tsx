// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createContext, useContext, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { ModalKeyboard } from '@/components/ModalKeyboard';
import { useWindowInsets } from '@/layout/bottomInset';
import { useDialogRoom } from '@/layout/useModalKeyboard';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

type DialogSpace = { tight: boolean; keyboard: number; room: number };

/** What the dialog around has (see useDialogRoom): what it holds may pack itself for it too. */
const Space = createContext<DialogSpace>({ tight: false, keyboard: 0, room: Infinity });

/** Whether the dialog this is in is packed, so that its content can be too: a field and its button in a row, no side notes. */
export function useDialogTight(): boolean {
  return useContext(Space).tight;
}

/** The keyboard under the dialog this is in and the room above it, for a content that needs more than a packed dialog's. */
export function useDialogSpace(): { keyboard: number; room: number } {
  const { keyboard, room } = useContext(Space);
  return { keyboard, room };
}

/**
 * A dialog of the notification center: from the bottom of a phone's screen,
 * above the keyboard, or a card in the middle of a computer's window. `children`
 * is what it shows, `actions` the buttons under it. With the keyboard taking most of
 * the window (a phone held sideways) it packs itself: the buttons go up beside the title.
 */
export function DialogFrame({ title, children, actions, onClose }: { title: string; children: ReactNode; actions: ReactNode; onClose: () => void }) {
  const insets = useWindowInsets();
  // Above the keyboard the gesture bar is under it: the dialog leaves no room for it again.
  const { keyboard, room, tight } = useDialogRoom();
  const heading = (
    <Text style={[styles.title, tight && styles.titleTight]} numberOfLines={1}>
      {title}
    </Text>
  );
  return (
    <Modal visible transparent animationType={ON_COMPUTER ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <ModalKeyboard style={[styles.screen, ON_COMPUTER && styles.middle]}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.dialog, ON_COMPUTER ? styles.card : { paddingBottom: (keyboard > 0 ? 0 : insets.bottom) + spacing.md }, tight && [styles.tight, { maxHeight: room }]]} role="dialog" accessibilityLabel={title}>
          <Space.Provider value={{ tight, keyboard, room }}>
            {tight ? (
              <View style={styles.head}>
                {heading}
                <View style={styles.actions}>{actions}</View>
              </View>
            ) : (
              heading
            )}
            {children}
            {tight ? null : <View style={styles.actions}>{actions}</View>}
          </Space.Provider>
        </View>
      </ModalKeyboard>
    </Modal>
  );
}

/** A button of the dialog: quiet, or its main one. */
export function DialogButton({ label, onPress, main, accessibilityLabel }: { label: string; onPress: () => void; main?: boolean; accessibilityLabel?: string }) {
  const tight = useDialogTight();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.button, tight && styles.buttonTight, main && styles.main, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Text style={[styles.buttonText, main && styles.mainText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  middle: { justifyContent: 'center', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.5)' },
  dialog: {
    maxHeight: '88%',
    flexShrink: 1,
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.raised,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
  },
  card: { width: 480, maxWidth: '92%', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, boxShadow: '0 8px 28px rgba(0,0,0,0.45)' },
  tight: { padding: spacing.sm, gap: spacing.xs, paddingBottom: spacing.sm, paddingTop: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  titleTight: { flex: 1, fontSize: 15 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button: { minHeight: ON_COMPUTER ? 34 : 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 8 },
  buttonTight: { minHeight: 36 },
  main: { backgroundColor: 'rgba(128,136,255,0.14)', paddingHorizontal: spacing.lg },
  buttonText: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  mainText: { color: colors.accent },
  pressed: { opacity: 0.6 },
});
