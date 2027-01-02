// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map: who started whom, what was asked of the agents and what came out, as a map or as a tree.
import { useNavigation } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConnectionBanner } from '@/components/ConnectionBanner';
import type { SheetOption } from '@/components/Sheet';
import { useLayoutClass } from '@/layout/size';
import { exportMap } from '@/session-map/export';
import { useMapModel, type MapModel } from '@/session-map/model';
import { usePng } from '@/session-map/png';
import { useMapPrefs, type MapMode } from '@/session-map/prefs';
import { goTo, type Navigation } from '@/session-map/open';
import { hasWindow, openInWindow } from '@/session-map/place';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import { useCanOpenWindows } from '@/windows/open';
import type { Project } from '@/projects/model';
import type { MapNode } from '@axiboard/shared/session-map/types';
import { Beside } from './Beside';
import { CardMenu } from './CardMenu';
import { Details, type DetailsActions } from './Details';
import { MapCanvas } from './MapCanvas';
import { MapFilterBar } from './MapFilterBar';
import { MapHeader } from './MapHeader';
import { MapTree } from './MapTree';

/** Two taps this close on one card open it. */
export const DOUBLE_MS = 300;

/** Which card is open beside the map, and which menu shows. */
function useOpening(model: MapModel) {
  const navigation = useNavigation() as unknown as Navigation;
  const canOpenWindows = useCanOpenWindows();
  const [beside, setBeside] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>(null);
  const [last, setLast] = useState<{ id: string; at: number } | null>(null);
  const node = (id: string | null) => (id ? (model.index.get(id)?.node ?? null) : null);
  const actions: DetailsActions = {
    openHere: setBeside,
    goTo: (id) => {
      // Asked from a card that shows: it is there.
      void goTo(navigation, node(id)!, model.data.sessions);
    },
    openWindow: canOpenWindows ? (id) => void openInWindow(node(id)!, model.data.projects) : null,
    menu: setMenu,
    // With the panel open, what is chosen shows there.
    select: (id) => {
      model.select(id);
      if (id) setBeside((open) => (open ? id : open));
    },
  };
  const pick = (id: string) => {
    const now = Date.now();
    actions.select(id);
    if (last?.id === id && now - last.at < DOUBLE_MS) setBeside(id);
    setLast({ id, at: now });
  };
  return { actions, pick, beside: node(beside), menu: node(menu), project, setBeside, setMenu, setProject };
}

/** The ways to open a card, as the desktop's menu has them: a window of its own first. */
function waysTo(node: MapNode | null, isWide: boolean, { openWindow, openHere, goTo: go }: DetailsActions): SheetOption[] {
  if (!node) return [];
  const { id } = node;
  return [...(openWindow && hasWindow(node) ? [{ label: 'Open in new window', onPress: () => openWindow(id) }] : []), { label: isWide ? 'Beside the map' : 'Open here', onPress: () => openHere(id) }, { label: 'Go to it', onPress: () => go(id) }];
}

function Notes({ model: { data, seen } }: { model: MapModel }) {
  let empty: string | null = null;
  if (!seen.roots.length) empty = data.facts.sessions.length ? 'Nothing like this. Change the filters.' : 'No sessions yet.';
  return (
    <>
      {data.error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {`The links between sessions cannot be read: ${data.error}`}
        </Text>
      ) : null}
      {data.loading ? <ActivityIndicator color={colors.accent} style={styles.note} accessibilityLabel="Loading" /> : null}
      {!data.loading && empty ? <Text style={styles.note}>{data.online ? empty : 'The computer is not connected.'}</Text> : null}
    </>
  );
}

type Opening = ReturnType<typeof useOpening>;

type MainProps = { model: MapModel; mode: MapMode; opening: Opening; covered: number; isWide: boolean };

function Main({ model, mode, opening, covered, isWide }: MainProps) {
  const { pick, setMenu, setProject } = opening;
  return (
    <View style={styles.main}>
      <Notes model={model} />
      {mode === 'map' ? <MapCanvas model={model} covered={covered} isWide={isWide} onPick={pick} onMenu={setMenu} onProject={setProject} onBackground={() => model.select(null)} /> : <MapTree model={model} onPick={pick} onMenu={setMenu} onProject={setProject} />}
    </View>
  );
}

/** What the map has room for beside it: the details at its side, and the panel of an open thing. */
export const roomFor = (width: number, isWide: boolean) => ({ side: isWide && width >= SIDE_FROM, panel: isWide && width >= PANEL_FROM });
const SIDE_FROM = 660;
const PANEL_FROM = 760;
/** The most of the map the sheet of the details covers. */
const SHEET = 0.62;

/** The chosen card's facts, at the side or from the foot, unless a panel has their place. */
type FactsProps = { model: MapModel; isWide: boolean; atSide: boolean; opening: Opening; onHeight: (height: number) => void };

function Facts({ model, isWide, atSide, opening, onHeight }: FactsProps) {
  const insets = useSafeAreaInsets();
  const found = model.selected ? model.index.get(model.selected) : undefined;
  if (opening.beside || !found) return null;
  return (
    <View style={atSide ? styles.side : [styles.sheet, { paddingBottom: insets.bottom }]} onLayout={({ nativeEvent: { layout } }) => onHeight(layout.height)}>
      <Details found={found} isWide={isWide} actions={opening.actions} />
    </View>
  );
}

/** Beside the map where there is room, over the whole screen where there is not. */
function Panel({ beside: { beside, setBeside }, projects, atSide }: { beside: Opening; projects: readonly Project[]; atSide: boolean }) {
  if (!beside) return null;
  return (
    <View style={atSide ? styles.panel : styles.over}>
      <Beside node={beside} projects={projects} atSide={atSide} onClose={() => setBeside(null)} />
    </View>
  );
}

export function SessionMapScreen() {
  const isWide = useLayoutClass() !== 'compact' || ON_COMPUTER;
  const model = useMapModel();
  const saved = useMapPrefs((s) => s.mode);
  const setMode = useMapPrefs((s) => s.setMode);
  const mode = saved ?? (isWide ? 'map' : 'tree');
  const opening = useOpening(model);
  const { png, element } = usePng();
  const [width, setWidth] = useState(0);
  const [sheet, setSheet] = useState(0);
  // Until it is measured a wide screen is taken to have the room.
  const room = roomFor(width || PANEL_FROM, isWide);
  const { data } = model;
  const project = data.projects.find(({ id }) => id === opening.project) ?? null;
  return (
    <View style={styles.screen}>
      <MapHeader mode={mode} onMode={setMode} onExport={(kind) => void exportMap(kind, model.seen, png)} />
      <ConnectionBanner />
      <MapFilterBar model={model} />
      <View style={styles.body} onLayout={({ nativeEvent: { layout } }) => setWidth(layout.width)}>
        <Main model={model} mode={mode} opening={opening} isWide={isWide} covered={!room.side && model.selected ? sheet : 0} />
        <Facts model={model} isWide={isWide} atSide={room.side} opening={opening} onHeight={setSheet} />
        {room.panel ? <Panel beside={opening} projects={data.projects} atSide /> : null}
      </View>
      {room.panel ? null : <Panel beside={opening} projects={data.projects} atSide={false} />}
      <CardMenu node={opening.menu} project={project} sessions={data.sessions} ways={waysTo(opening.menu, isWide, opening.actions)} onClose={() => opening.setMenu(null)} onProjectClose={() => opening.setProject(null)} />
      {element}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1, flexDirection: 'row', minHeight: 0 },
  main: { flex: 1, minWidth: 0 },
  note: { color: colors.textFaint, fontSize: 13, textAlign: 'center', padding: spacing.lg },
  error: { color: colors.danger, fontSize: 13, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  side: { width: 320, borderStartWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
  panel: { width: '48%', minWidth: 360, borderStartWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: `${SHEET * 100}%`, borderTopLeftRadius: 16, borderTopRightRadius: 16, backgroundColor: colors.raised, boxShadow: '0 -8px 28px rgba(0,0,0,0.45)' },
  over: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
});
