// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { regions } from '@/app-theme/active';
import { ComputerChoices } from '@/components/ComputerSwitcher';
import { ON_COMPUTER } from '@/shell/words';
import { useConnection } from '@/store/connection';
import { colors } from '@/theme';
import { quotaTitle } from '@/usage/quotas';
import { openWindow, useBesideSidebar, useCanOpenWindows } from '@/windows/open';
import { BarTip } from './BarTip';
import { useBarTip } from './bar-tip';
import { Hover } from './Hover';
import { STATUS_BAR_HEIGHT } from './look';
import { QuotaBars } from './QuotaBars';
import { useBarFigures } from './useBarFigures';

const LEVEL = { low: undefined, mid: { color: colors.attention }, high: { color: colors.danger, fontWeight: '700' as const } };

type Part = 'counts' | 'resources' | 'quotas';
/** The pages of the parts that have one: a click opens it here, the tooltip's button in a window of its own. */
const PAGES = { resources: 'processes', quotas: 'stats' } as const;

/**
 * Whether the window has the status bar: on a computer, and on DeX or a tablet's wide window, where the app has a sidebar and
 * windows of its own. Not on a phone nor on a Duo, and not before a computer is paired.
 */
export function useStatusBarShown(): boolean {
  const beside = useBesideSidebar();
  const paired = useConnection((s) => !!s.desktop);
  return paired && (ON_COMPUTER || beside);
}

/** Which computer the bar is about, and the list to choose another. */
function Computer() {
  const desktop = useConnection((s) => s.desktop);
  const state = useConnection((s) => s.status.state);
  const [choosing, setChoosing] = useState(false);
  if (!desktop) return null;
  const online = state === 'online';
  return (
    <>
      <Pressable onPress={() => setChoosing(true)} style={styles.computer} accessibilityRole="button" accessibilityLabel={`Computer: ${desktop.name}. Choose another`}>
        <View style={[styles.dot, { backgroundColor: online ? colors.running : state === 'connecting' ? colors.attention : colors.danger }]} />
        <Text style={[styles.text, styles.name]} numberOfLines={1}>
          {online ? desktop.name : `${desktop.name}: ${state === 'connecting' ? 'connecting…' : 'not connected'}`}
        </Text>
        <Ionicons name="chevron-up" size={12} color={colors.textFaint} />
      </Pressable>
      <ComputerChoices visible={choosing} onClose={() => setChoosing(false)} />
    </>
  );
}

/** The memory and the disk, each in amber or red when it gets close to its limit; right after the counts, as if they were part of them. */
function Resources({ resources, isAfter }: { resources: ReturnType<typeof useBarFigures>['resources']; isAfter: boolean }) {
  const { ram, disk, ramLevel, diskLevel } = resources;
  return (
    <View style={styles.resources}>
      {isAfter ? <Text style={styles.text}>·</Text> : null}
      {ram ? <Text style={[styles.text, LEVEL[ramLevel]]}>{ram}</Text> : null}
      {ram && disk ? <Text style={styles.text}>·</Text> : null}
      {disk ? <Text style={[styles.text, LEVEL[diskLevel]]}>{disk}</Text> : null}
    </View>
  );
}

/**
 * The desktop's status bar, along the bottom of the window (useStatusBarShown): at the left the counts, the memory and the disk of
 * the computer in use, at the right the quotas of Claude and Codex, and which computer that is, to choose another. The mouse over a part shows
 * what it says in full (BarTip.tsx); a click on the memory opens the Task Manager, one on the quotas Stats.
 */
export function StatusBar() {
  const { counts, resources, quotas } = useBarFigures();
  const canOpenWindows = useCanOpenWindows();
  const { bottom } = useSafeAreaInsets();
  const { part, show, keep, leave, close } = useBarTip<Part>();
  const [lefts, setLefts] = useState<Partial<Record<Part, number>>>({});

  const titles: Record<Part, string> = { counts: counts?.title ?? '', resources: resources.title, quotas: quotaTitle(quotas) };
  const page = part && part !== 'counts' ? PAGES[part] : null;
  const popOut =
    page && canOpenWindows
      ? () => {
          openWindow({ kind: page });
          close();
        }
      : undefined;
  const over = (name: Part, children: ReactNode) => (
    <Hover onEnter={() => show(name)} onLeave={leave} onLayout={({ nativeEvent }) => setLefts((all) => ({ ...all, [name]: nativeEvent.layout.x }))} style={name === 'resources' ? [styles.whole, !!counts && styles.after] : styles.shrinks}>
      {children}
    </Hover>
  );
  const opens = (name: keyof typeof PAGES, label: string, children: ReactNode) =>
    over(
      name,
      <Pressable
        onPress={() => {
          close();
          router.navigate(`/${PAGES[name]}`);
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        {children}
      </Pressable>,
    );
  return (
    <>
      <View style={[styles.bar, { height: STATUS_BAR_HEIGHT + bottom, paddingBottom: bottom }]}>
        {counts
          ? over(
              'counts',
              <Text style={styles.text} numberOfLines={1}>
                {counts.text}
              </Text>,
            )
          : null}
        {resources.ram || resources.disk ? opens('resources', 'Task Manager', <Resources resources={resources} isAfter={!!counts} />) : null}
        <View style={styles.space} />
        {quotas.length ? opens('quotas', 'Stats', <QuotaBars groups={quotas} />) : null}
        {/* On a computer the sidebar has it, on top. */}
        {ON_COMPUTER ? null : <Computer />}
      </View>
      {part && titles[part] ? <BarTip text={titles[part]} left={lefts[part] ?? 0} bottom={STATUS_BAR_HEIGHT + bottom} onEnter={keep} onLeave={leave} onOpenWindow={popOut} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 12,
    backgroundColor: regions?.statusBar.background ?? colors.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  text: { color: regions?.statusBar.foreground ?? colors.textDim, fontSize: 12.5 },
  resources: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // In a narrow window these give way before the memory does.
  shrinks: { flexShrink: 1, minWidth: 0, overflow: 'hidden' },
  whole: { flexShrink: 0 },
  after: { marginStart: -8 },
  space: { flex: 1 },
  computer: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '45%' },
  name: { flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
