// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Over the one list of projects and sessions, in two rows: the search, the grouping and New; then By project, By agent or All
// sessions, and the projects without sessions. With no mouse to rest on an icon, each has a word of its own.
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useKnowsPullRequests } from '@/session-extras/list';
import { ListSearchField } from '@/components/search/ListSearchField';
import { Sheet, type SheetOption } from '@/components/Sheet';
import { tabGlyph } from '@/components/tab-glyphs';
import { GROUP_MODES } from '@/projects/drawer';
import { useListUi } from '@/projects/list-ui';
import { useOneList } from '@/projects/one-list';
import { useViewPrefs } from '@/sessions/list-prefs';
import { useShared } from '@/sessions/shared-search';
import { useCapability } from '@/store/connection';
import { SIDE_EDGE, SIDE_FIELD } from '@/computer/look';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { ListSearch } from '@axiboard/shared/list-search';
import { emptyWords, LIST_VIEWS, type ListView } from '@axiboard/shared/one-list';
import { groupChoices } from '@axiboard/shared/session-view-model';

type Icon = (size: number, color: string) => ReactElement;

const ofFont = (name: keyof typeof Ionicons.glyphMap): Icon =>
  function icon(size, color) {
    return <Ionicons name={name} size={size} color={color} />;
  };

const VIEWS: Record<ListView, { icon: Icon; word: string }> = {
  projects: { icon: ofFont('briefcase-outline'), word: 'Projects' },
  agents: { icon: tabGlyph('agents') ?? ofFont('people-outline'), word: 'Agents' },
  sessions: { icon: ofFont('list'), word: 'All' },
};

/** The grouping of the view on show: the drawers', or that of all the sessions. By agent there is no other. */
function useGrouping(): { label: string; options: SheetOption[] } | null {
  const view = useOneList((s) => s.view);
  const mode = useListUi((s) => s.groupMode);
  const setMode = useListUi((s) => s.setGroupMode);
  const by = useViewPrefs((s) => s.all.group.by);
  const change = useViewPrefs((s) => s.change);
  const knowsPullRequests = useKnowsPullRequests();
  if (view === 'agents') return null;
  const chosen = view === 'projects' ? mode : by;
  const choices: { key: string; label: string; pick: () => void }[] =
    view === 'projects' ? GROUP_MODES.map(({ key, label }) => ({ key, label, pick: () => setMode(key) })) : groupChoices(false, knowsPullRequests).map(([key, label]) => ({ key, label: key === 'none' ? 'No groups' : label, pick: () => change('all', { group: { by: key } }) }));
  return {
    label: choices.find((choice) => choice.key === chosen)?.label ?? 'Group',
    options: choices.map(({ key, label, pick }) => ({ label, hint: key === chosen ? 'current' : undefined, onPress: pick })),
  };
}

/** The buttons of the field: three last while the app runs, "Search titles only" is kept. */
function useSearchOptions(): { options: ListSearch; setOption: (option: keyof ListSearch, on: boolean) => void } {
  const [options, setOptions] = useShared('all', 'options');
  const titlesOnly = useOneList((s) => s.titlesOnly);
  const choose = useOneList((s) => s.choose);
  const setOption = (option: keyof ListSearch, on: boolean) => {
    if (option === 'titlesOnly') choose({ titlesOnly: on });
    else setOptions((before) => ({ ...before, [option]: on }));
  };
  return { options: { ...options, titlesOnly }, setOption };
}

function GroupButton({ grouping: { label, options } }: { grouping: { label: string; options: SheetOption[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.group, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Group sessions by ${label}`}>
        <Text style={styles.text} numberOfLines={1}>
          {label}
        </Text>
        <Ionicons name="chevron-down" size={13} color={colors.textDim} />
      </Pressable>
      <Sheet visible={open} title="Group sessions by" options={options} onClose={() => setOpen(false)} />
    </>
  );
}

/** The way to the session map, with a computer that has it. */
function MapButton({ disabled }: { disabled: boolean }) {
  const has = useCapability('get-session-map');
  if (!has) return null;
  return (
    <Pressable onPress={() => router.push('/session-map' as Href)} disabled={disabled} style={({ pressed }) => [styles.map, pressed && styles.pressed, disabled && styles.off]} accessibilityRole="button" accessibilityLabel="Session map" accessibilityHint="Who started whom" accessibilityState={{ disabled }}>
      <Ionicons name="git-network-outline" size={ON_COMPUTER ? 16 : 19} color={colors.textDim} />
      {ON_COMPUTER ? null : <Text style={styles.mapWord}>Map</Text>}
    </Pressable>
  );
}

/** New project; over the sessions it asks whether a project or a session is wanted. */
function NewButton({ disabled, onProject, onSession }: { disabled: boolean; onProject: () => void; onSession: () => void }) {
  const [open, setOpen] = useState(false);
  const asks = useOneList((s) => s.view) !== 'projects';
  return (
    <>
      <Pressable onPress={asks ? () => setOpen(true) : onProject} disabled={disabled} style={({ pressed }) => [styles.add, pressed && styles.pressed, disabled && styles.off]} accessibilityRole="button" accessibilityLabel={asks ? 'New project or session' : 'New project'} accessibilityState={{ disabled }}>
        <Ionicons name="add" size={ON_COMPUTER ? 17 : 20} color={colors.accent} />
        {ON_COMPUTER ? null : <Text style={styles.addWord}>New</Text>}
      </Pressable>
      <Sheet
        visible={open}
        title="New"
        options={[
          { label: 'New project', onPress: onProject },
          { label: 'New session', onPress: onSession },
        ]}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** By project, by agent or all the sessions. On a computer the one chosen has its name, and the mouse says the others'. */
function ViewSwitch() {
  const view = useOneList((s) => s.view);
  const choose = useOneList((s) => s.choose);
  return (
    <View style={styles.views} accessibilityRole="tablist">
      {LIST_VIEWS.map(([key, name]) => {
        const on = key === view;
        const word = ON_COMPUTER ? name : VIEWS[key].word;
        return (
          <Pressable key={key} onPress={() => choose({ view: key })} style={[styles.view, on && styles.viewOn]} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{ selected: on }}>
            {VIEWS[key].icon(ON_COMPUTER ? 15 : 17, on ? colors.text : colors.textDim)}
            {on || !ON_COMPUTER ? (
              <Text style={[styles.viewText, on && styles.viewTextOn]} numberOfLines={1}>
                {word}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const NOTICE_MS = 4000;

/** The projects without sessions: their number, and whether they are listed. A tap says in full what it did. */
function Empties({ count, onNotice }: { count: number; onNotice: (text: string) => void }) {
  const showsEmpty = useOneList((s) => s.showsEmpty);
  const choose = useOneList((s) => s.choose);
  if (!count) return null;
  const press = () => {
    choose({ showsEmpty: !showsEmpty });
    if (!ON_COMPUTER) onNotice(emptyWords(count, !showsEmpty, 'tap'));
  };
  return (
    <Pressable onPress={press} style={({ pressed }) => [styles.empties, pressed && styles.pressed]} accessibilityRole="checkbox" accessibilityState={{ checked: showsEmpty }} accessibilityLabel={emptyWords(count, showsEmpty, ON_COMPUTER ? 'click' : 'tap')}>
      <Ionicons name={showsEmpty ? 'checkbox' : 'square-outline'} size={ON_COMPUTER ? 16 : 20} color={showsEmpty ? colors.accent : colors.textDim} />
      {/* Hidden from what reads the words: the label above is the name of the whole. */}
      <Text style={styles.text} numberOfLines={1} aria-hidden>
        <Text style={styles.count}>{count}</Text> empty
      </Text>
    </Pressable>
  );
}

function useNotice(): [string | null, (text: string) => void] {
  const [notice, setNotice] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = (text: string) => {
    clearTimeout(timer.current);
    setNotice(text);
    timer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  };
  return [notice, say];
}

type Props = {
  query: string;
  onQuery: (text: string) => void;
  /** Why what is written is not searched. */
  error: string | null;
  /** How many projects have no session. */
  empty: number;
  online: boolean;
  onNewProject: () => void;
  onNewSession: () => void;
  /** At the end of the second row. */
  more?: ReactNode;
  children?: ReactNode;
};

export function OneListControls({ query, onQuery, error, empty, online, onNewProject, onNewSession, more, children }: Props) {
  const grouping = useGrouping();
  const { options, setOption } = useSearchOptions();
  const [notice, say] = useNotice();
  const beside = (
    <>
      {grouping ? <GroupButton grouping={grouping} /> : null}
      <MapButton disabled={!online} />
      <NewButton disabled={!online} onProject={onNewProject} onSession={onNewSession} />
    </>
  );
  return (
    <View style={styles.controls}>
      <ListSearchField query={query} onQuery={onQuery} label="Search projects and sessions" options={options} onOption={setOption} error={error} beside={beside} />
      <View style={styles.row}>
        <ViewSwitch />
        <Empties count={empty} onNotice={say} />
        {more}
      </View>
      {notice ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

// Rows of a finger, lower under a mouse.
const FIELD = ON_COMPUTER ? 34 : 44;

const styles = StyleSheet.create({
  controls: { paddingHorizontal: SIDE_EDGE, paddingTop: spacing.sm, paddingBottom: ON_COMPUTER ? 6 : 2, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: ON_COMPUTER ? 10 : spacing.sm },
  group: { height: FIELD, maxWidth: 130, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: spacing.sm + 2, borderRadius: 8, backgroundColor: colors.surface, ...SIDE_FIELD },
  add: { height: FIELD, minWidth: ON_COMPUTER ? 34 : 46, alignItems: 'center', justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: 'rgba(128,136,255,0.4)', backgroundColor: 'rgba(128,136,255,0.12)' },
  map: { height: FIELD, minWidth: ON_COMPUTER ? 34 : 46, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: colors.surface },
  mapWord: { color: colors.textDim, fontSize: 11, lineHeight: 13 },
  addWord: { color: colors.accent, fontSize: 11, lineHeight: 13 },
  views: { flexDirection: 'row', flexShrink: 1, flexGrow: ON_COMPUTER ? 0 : 1, padding: 2, borderRadius: 9, backgroundColor: colors.surface },
  view: { flexGrow: ON_COMPUTER ? 0 : 1, flexShrink: 1, height: ON_COMPUTER ? 26 : 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: ON_COMPUTER ? 9 : 7, borderRadius: 7 },
  viewOn: { backgroundColor: 'rgba(128,136,255,0.22)' },
  viewText: { flexShrink: 1, color: colors.textDim, fontSize: 13 },
  viewTextOn: { color: colors.text, fontWeight: '600' },
  empties: { height: ON_COMPUTER ? 26 : 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  text: { flexShrink: 1, color: colors.textDim, fontSize: 13 },
  count: { color: colors.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  notice: { color: colors.textDim, fontSize: 13 },
  pressed: { opacity: 0.6 },
  off: { opacity: 0.4 },
});
