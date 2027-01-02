// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance, type ViewStyle } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { useWindowInsets } from '@/layout/bottomInset';
import { sheetBounds } from '@/layout/sheet';
import { useWindowHeight } from '@/layout/size';
import { menuPlace, type MenuPlace } from '@/shell/pointer';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';

export type SheetOption = { label: string; onPress: () => void; destructive?: boolean; hint?: string; disabled?: boolean; stay?: boolean };

const MENU_WIDTH = 300;
const CARD_WIDTH = 480;
const EDGE = 8;

/** A menu's place: from the pointer down, or up in the lower half of the window, whole inside it. */
export function menuStyle({ x, y, width, height }: MenuPlace): ViewStyle {
  const left = Math.max(EDGE, Math.min(x, width - MENU_WIDTH - EDGE));
  return y < height / 2 ? { left, top: y, width: MENU_WIDTH, maxHeight: height - y - EDGE } : { left, bottom: height - y, width: MENU_WIDTH, maxHeight: y - EDGE };
}

/**
 * Options to choose from: a bottom sheet, the same on iOS and Android. On a
 * computer a menu beside the pointer, or with content of its own a card in the
 * middle. `footer` is a line under the options. `fromEnd`: what is long opens at its end.
 */
export function Sheet({ visible, title, options, onClose, children, footer, closeLabel = 'Cancel', fromEnd = false }: { visible: boolean; title?: string; options?: SheetOption[]; onClose: () => void; children?: ReactNode; footer?: string; closeLabel?: string; fromEnd?: boolean }) {
  const list = useRef<ScrollViewInstance>(null);
  const insets = useWindowInsets();
  const height = useWindowHeight();
  const keyboard = useKeyboardState((state) => (state.isVisible ? state.height : 0));
  // Where the pointer was as it opened: it moves on while the menu is open.
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setPlace(children ? null : menuPlace());
  }
  const shape = !ON_COMPUTER ? sheetBounds({ height, top: insets.top, bottom: insets.bottom }, keyboard) : place ? [styles.menu, menuStyle(place)] : [styles.menu, styles.card];
  return (
    <Modal visible={visible} transparent animationType={ON_COMPUTER ? 'none' : 'slide'} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={[styles.backdrop, ON_COMPUTER && !!place && styles.clear]} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, shape]}>
        {title ? (
          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>
        ) : null}
        <ScrollView ref={list} style={styles.list} keyboardShouldPersistTaps="handled" onContentSizeChange={fromEnd ? () => list.current?.scrollToEnd({ animated: false }) : undefined}>
          {children}
          {options?.map((option, index) => (
            <Pressable
              // Labels can repeat (two sessions with the same title).
              key={`${index}:${option.label}`}
              onPress={() => {
                // `stay`: the option changes what the sheet shows, which stays open.
                if (!option.stay) onClose();
                option.onPress();
              }}
              disabled={option.disabled}
              style={({ pressed }) => [styles.option, ON_COMPUTER && styles.row, pressed && styles.pressed, option.disabled && styles.off]}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!option.disabled }}
            >
              <Text style={[styles.label, ON_COMPUTER && styles.rowLabel, option.destructive && { color: colors.danger }]}>{option.label}</Text>
              {option.hint ? <Text style={styles.hint}>{option.hint}</Text> : null}
            </Pressable>
          ))}
          {footer ? <Text style={styles.footer}>{footer}</Text> : null}
        </ScrollView>
        {/* Beside the pointer, a click anywhere else closes it (or Escape). */}
        {place ? null : (
          <Pressable onPress={onClose} style={({ pressed }) => [styles.option, styles.cancel, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={[styles.label, { color: colors.textDim }]}>{closeLabel}</Text>
          </Pressable>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' },
  sheet: {
    backgroundColor: colors.raised,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    paddingTop: spacing.md,
    maxHeight: '75%',
  },
  menu: {
    position: 'absolute',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    boxShadow: '0 8px 28px rgba(0,0,0,0.45)',
    overflow: 'hidden',
  },
  card: { top: '12%', left: '50%', width: CARD_WIDTH, maxWidth: '92%', transform: [{ translateX: '-50%' }] },
  clear: { backgroundColor: 'transparent' },
  row: { paddingHorizontal: spacing.lg, paddingVertical: 8, borderTopWidth: 0 },
  rowLabel: { fontSize: 15 },
  title: { color: colors.textDim, fontSize: 13, textAlign: 'center', paddingHorizontal: spacing.xl, paddingBottom: spacing.sm },
  list: { flexGrow: 0 },
  option: { paddingHorizontal: spacing.xl, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  cancel: { marginTop: spacing.xs },
  pressed: { backgroundColor: colors.surface },
  off: { opacity: 0.4 },
  label: { color: colors.text, fontSize: 17 },
  hint: { color: colors.textFaint, fontSize: 12, marginTop: 2 },
  footer: { color: colors.textFaint, fontSize: 13, lineHeight: 18, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
