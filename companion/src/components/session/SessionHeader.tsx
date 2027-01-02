// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { homeHref } from '@/needs/home';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ContextMeter, useContextUsage } from '@/components/ContextMeter';
import { HeaderButton } from '@/components/HeaderButton';
import { STATE_COLORS } from '@/components/SessionFacts';
import { InnerLine } from '@/components/page/ComputerLine';
import { BandActions, BandButton, BandTitle } from '@/components/project/tabs/SessionBand';
import { AboutSession } from '@/components/session/AboutSession';
import type { Session, SessionState } from '@/sessions/model';
import { ON_COMPUTER } from '@/shell/words';
import { chrome, colors, spacing } from '@/theme';
import { WindowPin } from '@/windows/WindowPin';
import { SESSION_WINDOW, useSessionPopOut } from '@/windows/SessionPopOut';

export type SessionTab = 'chat' | 'terminal';
/** The project's Sessions tab has the desktop's third one. */
export type SessionsSegment = SessionTab | 'cards';

const TABS: { key: SessionsSegment; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'chat', label: 'Chat', icon: 'book-outline' },
  { key: 'terminal', label: 'Terminal', icon: 'terminal-outline' },
  { key: 'cards', label: 'Cards', icon: 'grid-outline' },
];

const CHAT_TERMINAL: readonly SessionsSegment[] = ['chat', 'terminal'];

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace(homeHref);
}

/**
 * Chat | Terminal, 40pt, with an amber pip on Chat while the session waits for
 * the user. `keys` picks other segments (a project's Sessions tab adds Cards).
 * `compact` is the narrower one in that tab's bar: 34pt, and only the icons
 * when `iconsOnly`.
 */
export function SegmentedControl<T extends SessionsSegment = SessionTab>({ tab, onChange, waiting, compact, iconsOnly, keys }: { tab: T; onChange: (tab: T) => void; waiting: boolean; compact?: boolean; iconsOnly?: boolean; keys?: readonly T[] }) {
  return (
    <View style={[styles.segments, compact && styles.segmentsCompact]} accessibilityRole="tablist">
      {TABS.filter(({ key }) => (keys ?? CHAT_TERMINAL).includes(key)).map(({ key, label, icon }) => {
        const on = key === tab;
        return (
          <Pressable key={key} onPress={() => onChange(key as T)} style={[styles.segment, compact ? styles.segmentCompact : styles.segmentWide, on && styles.segmentOn]} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={key === 'chat' && waiting ? `${label}, waiting for you` : label}>
            <Ionicons name={icon} size={16} color={on ? colors.text : colors.textDim} />
            {iconsOnly ? null : <Text style={[styles.segmentText, compact && styles.segmentTextCompact, on && styles.segmentTextOn]}>{label}</Text>}
            {key === 'chat' && waiting ? <View style={styles.pip} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A session's header: back, its state dot, title and a subtitle that says
 * what it does, the session actions; under it the session that started it,
 * when another one did, and Chat | Terminal (not for a plain terminal, which
 * has no chat). `onFind` adds a search button (find in what is shown).
 * `back` false: a window of its own, which goes nowhere.
 */
type HeaderProps = {
  back?: boolean;
  title: string;
  subtitle: string;
  state: SessionState;
  onMore?: () => void;
  onFind?: () => void;
  /** The find bar is open. */
  finding?: boolean;
  tab: SessionTab;
  onTab: (tab: SessionTab) => void;
  showTabs: boolean;
  /** The session shown, for the link to the one that started it. */
  session?: Session;
};

/** A computer's: the same one band as over a session of a project. */
function ComputerBand({ back, subtitle, state, onMore, onFind, finding, tab, onTab, showTabs, session }: HeaderProps) {
  return (
    <View style={styles.band}>
      {back ? <BandButton icon="chevron-back" label="Back" onPress={goBack} /> : null}
      <BandTitle sessionId={session?.sessionId ?? ''} session={session} state={state} about={subtitle} />
      {showTabs ? <SegmentedControl tab={tab} onChange={onTab} waiting={state === 'attention'} compact /> : null}
      <BandActions session={session} running={state !== 'idle'} onMore={onMore}>
        <WindowPin />
        {onFind ? <BandButton icon={finding ? 'close' : 'search-outline'} label={finding ? 'Close find' : 'Find'} onPress={onFind} /> : null}
      </BandActions>
    </View>
  );
}

export function SessionHeader(props: HeaderProps) {
  const { back = true, title, subtitle, state, onMore, onFind, finding = false, tab, onTab, showTabs, session } = props;
  const { top } = useSafeAreaInsets();
  const dot = STATE_COLORS[state];
  const context = useContextUsage(session?.sessionId);
  const popOut = useSessionPopOut(session?.sessionId);
  if (ON_COMPUTER) return <ComputerBand {...props} back={back} />;
  return (
    <View style={[styles.container, { paddingTop: top }]}>
      <View style={[styles.bar, !back && styles.barAlone]}>
        {back ? (
          <Pressable onPress={goBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Back">
            <Ionicons name="chevron-back" size={24} color={chrome.header.text} />
          </Pressable>
        ) : null}
        <View style={[styles.dot, { backgroundColor: dot, borderColor: state === 'idle' ? colors.textFaint : dot }]} />
        <View style={styles.titles} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${subtitle}`}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <ContextMeter usage={context} />
        {popOut ? (
          <View style={styles.more}>
            <HeaderButton icon="open-outline" accessibilityLabel={SESSION_WINDOW} onPress={popOut} />
          </View>
        ) : null}
        {onFind ? (
          <View style={styles.more}>
            <HeaderButton icon={finding ? 'close' : 'search-outline'} accessibilityLabel={finding ? 'Close find' : 'Find'} onPress={onFind} />
          </View>
        ) : null}
        {onMore ? (
          <View style={styles.more}>
            <HeaderButton icon="ellipsis-horizontal" accessibilityLabel="Session actions" onPress={onMore} />
          </View>
        ) : null}
      </View>
      <InnerLine style={styles.line} />
      <AboutSession session={session} />
      {showTabs ? (
        <View style={styles.tabs}>
          <SegmentedControl tab={tab} onChange={onTab} waiting={state === 'attention'} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  band: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: spacing.md, paddingEnd: spacing.sm, backgroundColor: colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  container: { backgroundColor: chrome.header.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  bar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingStart: 6, paddingEnd: spacing.md },
  // Up into the room the bar leaves under its two lines of text.
  line: { marginTop: -6, paddingBottom: spacing.xs },
  barAlone: { paddingStart: spacing.lg },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 11, height: 11, borderRadius: 6, borderWidth: 1.5, marginStart: 2, marginEnd: spacing.sm },
  titles: { flex: 1, minWidth: 0 },
  title: { color: chrome.header.text, fontSize: 17, fontWeight: '700', lineHeight: 22 },
  subtitle: { color: chrome.header.faint, fontSize: 12, lineHeight: 16 },
  more: { marginStart: spacing.sm },
  tabs: { height: 54, paddingHorizontal: spacing.lg, paddingBottom: 7, justifyContent: 'center' },
  segments: { height: 40, flexDirection: 'row', backgroundColor: colors.background, borderRadius: 10, padding: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  segmentsCompact: { height: 34, borderRadius: 10 },
  segment: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 6 },
  segmentWide: { flex: 1 },
  // As wide as what is in it, so with no `flex` at all, not even one set back: `flex: 0` is a width of nothing on a
  // computer, and over `flex: 1` a `flexBasis: 'auto'` is one on a phone (the icons had no room and were gone).
  segmentCompact: { paddingHorizontal: 12, gap: 6, borderRadius: 6 },
  segmentTextCompact: { fontSize: 13 },
  segmentOn: { backgroundColor: colors.raised },
  segmentText: { color: colors.textDim, fontSize: 15, fontWeight: '600' },
  segmentTextOn: { color: '#e4e4fa' },
  pip: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.attention },
});
