// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { idNow } from '@/sessions/drafts';
import { request, useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';

/**
 * Nothing is sent while the CLI shows a menu in place of its prompt: Enter would answer it. The computer, which has the
 * terminal, says so; `send` is called when it does not, when it cannot say, and by a computer from before this. `held`:
 * the message on screen was kept back, until it changes.
 */
export function useHeldMessage(sessionId: string, text: string) {
  const canLook = useCapability('look-at-prompt');
  const [held, setHeld] = useState('');
  const [looking, setLooking] = useState(false);
  const message = `${sessionId}\n${text}`;
  if (held && held !== message) setHeld('');

  const look = async (send: () => void) => {
    setLooking(true);
    // What goes wrong here goes wrong with the message too, which says it.
    const { isHidden } = await request('look-at-prompt', [idNow(sessionId)]).catch(() => ({ isHidden: false }));
    setLooking(false);
    setHeld(isHidden ? message : '');
    if (!isHidden) send();
  };
  /** Sends unless a menu is in the way. */
  const unlessHidden = (send: () => void): void => {
    if (canLook) void look(send);
    else send();
  };
  return { held: held === message, looking, unlessHidden };
}

/** Why the message is still in the field, in the computer's own words. */
export function HeldNotice({ cli, onOpenTerminal }: { cli: string; onOpenTerminal: () => void }) {
  return (
    <View style={styles.strip} accessibilityRole="alert">
      <Text style={styles.text}>Not sent: {cli} is asking something in the terminal. Answer it there first.</Text>
      <Pressable onPress={onOpenTerminal} hitSlop={{ top: 4, bottom: 4 }} style={({ pressed }) => [styles.open, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.openText}>Open terminal</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { minHeight: 48, paddingVertical: 6, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: 'rgba(224,160,80,0.12)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(224,160,80,0.28)' },
  text: { flex: 1, color: colors.attention, fontSize: 13, lineHeight: 17, fontWeight: '600' },
  open: { height: 36, borderRadius: 10, paddingHorizontal: 11, justifyContent: 'center', backgroundColor: 'rgba(128,136,255,0.14)', borderWidth: 1, borderColor: 'rgba(128,136,255,0.35)' },
  openText: { color: '#c8ccff', fontSize: 13, fontWeight: '600' },
  pressed: { opacity: 0.7 },
});
