// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type ViewInstance } from 'react-native';

import { useAppTabs } from '@/components/AppTabBar';
import { NumberIcon } from '@/components/NumberIcon';
import { useTabNumbers } from '@/tabs/useTabNumbers';
import { chrome, colors } from '@/theme';
import type { Area } from './bubble-place';
import { SIDE_BACKGROUND } from './look';
import { NotificationsBubble } from './NotificationsBubble';

/**
 * The tabs on a computer: the desktop's strip, icons alone on top of the
 * sidebar, the list on show underlined (`side`), and lit the one the workspace
 * shows (`main`). Their names come up under the mouse (page-look.ts).
 * Notifications is not a page of the workspace, as on the desktop: its bell
 * opens a bubble over the sidebar.
 */
export function SideStrip({ side, main, onTab }: { side: string; main: string | null; onTab: (name: string) => void }) {
  const tabs = useAppTabs();
  const numbers = useTabNumbers();
  const strip = useRef<ViewInstance>(null);
  const bell = useRef<ViewInstance>(null);
  const [bubble, setBubble] = useState<{ bell: Area; strip: Area } | null>(null);
  const openBubble = () => {
    strip.current?.measureInWindow((x, y, width, height) => {
      const around = { x, y, width, height };
      bell.current?.measureInWindow((bellX, bellY, bellWidth, bellHeight) => setBubble({ strip: around, bell: { x: bellX, y: bellY, width: bellWidth, height: bellHeight } }));
    });
  };
  return (
    <View style={styles.strip} accessibilityRole="tablist" ref={strip}>
      {tabs.map(({ name, label, icon }) => {
        const isBell = name === 'notifications';
        const here = name === side;
        const lit = here || name === main || (isBell && !!bubble);
        const color = lit ? colors.text : chrome.tabBar.inactive;
        return (
          <Pressable key={name} ref={isBell ? bell : undefined} style={styles.tab} onPress={isBell ? openBubble : () => onTab(name)} accessibilityRole="tab" accessibilityState={{ selected: lit }} accessibilityLabel={label}>
            <NumberIcon name={icon} size={21} color={color} lit={lit} litColor={colors.text} text={numbers[name]} />
            <View style={[styles.line, here && styles.here]} />
          </Pressable>
        );
      })}
      {bubble ? <NotificationsBubble {...bubble} onClose={() => setBubble(null)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    flexDirection: 'row', height: 50, paddingHorizontal: 10, backgroundColor: SIDE_BACKGROUND,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  // Wide apart where there is room, as the desktop's are; closer in a narrow sidebar.
  tab: { flex: 1, maxWidth: 46, alignItems: 'center', justifyContent: 'center' },
  line: { position: 'absolute', left: 5, right: 5, bottom: 0, height: 2, borderRadius: 1 },
  here: { backgroundColor: colors.accent },
});
