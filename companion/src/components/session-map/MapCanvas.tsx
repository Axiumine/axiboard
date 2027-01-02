// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The map: a column for each step, cards joined by arrows, moved and brought closer. Only what is in sight is mounted.
import { useEffect, useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';

import { fit, isInSight, reveal, type Box } from '@/session-map/camera';
import { isLit, type MapModel } from '@/session-map/model';
import { colors } from '@/theme';
import { CARD_WIDTH, type MapLayout } from '@axiboard/shared/session-map/layout';
import { MapCard } from './MapCard';
import { MiniMap } from './MiniMap';
import { MapArrow, OriginPill, ProjectTitle, lineBox } from './MapMarks';
import { useCamera, type MapCamera } from './useCamera';
import { useCanvasGestures } from './useCanvasGestures';
import { ZoomBar } from './ZoomBar';

/** After a choice, long enough for a second tap to land where the first did. */
export const REVEAL_MS = 320;

type Props = { model: MapModel; onPick: (id: string) => void; onMenu: (id: string) => void; onProject: (projectId: string) => void; onBackground: () => void; covered: number; isWide: boolean };

const boxOf = ({ x, y, height }: { x: number; y: number; height: number }): Box => ({ x, y, width: CARD_WIDTH, height });

/** The whole map on the screen at first and after a change of the filters; the chosen card brought into sight. */
function useFraming({ move, view, current }: MapCamera, { layout, signature, selected }: MapModel, covered: number) {
  const latest = useRef({ layout, view, move, current, covered });
  useEffect(() => {
    latest.current = { layout, view, move, current, covered };
  });
  const isReady = view.width > 0 && layout.width > 0;
  useEffect(() => {
    if (isReady) latest.current.move(fit(latest.current.layout, latest.current.view));
  }, [isReady, signature]);
  useEffect(() => {
    if (!selected) return;
    const timer = setTimeout(() => {
      const { layout: map, view: all, move: to, current: from, covered: under } = latest.current;
      // What a sheet covers is not in sight.
      const room = { width: all.width, height: all.height - under };
      const card = map.cards.find(({ seen }) => seen.node.id === selected);
      if (card) to(reveal(from(), room, boxOf(card)));
    }, REVEAL_MS);
    return () => clearTimeout(timer);
  }, [selected]);
}

function Drawn({ camera, model, onPick, onMenu, onProject }: Omit<Props, 'onBackground' | 'covered' | 'isWide'> & { camera: MapCamera }) {
  const { layout, chain, selected } = model;
  const { drawn, view } = camera;
  const seen = (box: Box) => isInSight(drawn, view, box);
  const { lines, projects, origins, cards }: MapLayout = layout;
  return (
    <>
      {lines
        .filter((line) => seen(lineBox(line)))
        .map((line) => (
          <MapArrow key={line.to.seen.node.id} line={line} isLit={isLit(chain, line.to.seen) && (!line.from || isLit(chain, line.from.seen))} />
        ))}
      {projects.map((title) => (
        <ProjectTitle key={title.project.id ?? ''} title={title} onMenu={onProject} />
      ))}
      {origins
        .filter(({ y }) => seen({ x: 0, y, width: CARD_WIDTH, height: 34 }))
        .map((origin) => (
          <OriginPill key={origin.root.seen.node.id} origin={origin} isLit={isLit(chain, origin.root.seen)} />
        ))}
      {cards
        .filter((card) => seen(boxOf(card)))
        .map((card) => (
          <MapCard key={card.seen.node.id} card={card} isLit={isLit(chain, card.seen)} isChosen={selected === card.seen.node.id} onPick={onPick} onMenu={onMenu} />
        ))}
    </>
  );
}

export function MapCanvas({ model, onPick, onMenu, onProject, onBackground, covered, isWide }: Props) {
  const camera = useCamera();
  const over = useRef<ComponentRef<typeof View>>(null);
  const { gesture, isPress } = useCanvasGestures(over, camera);
  useFraming(camera, model, covered);
  const { width, height } = model.layout;
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => camera.setView({ width: layout.width, height: layout.height });
  return (
    <GestureHandlerRootView style={styles.fill}>
      <View ref={over} style={styles.stage} onLayout={measure}>
        <GestureDetector gesture={gesture}>
          <View style={styles.fill} collapsable={false}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => isPress() && onBackground()} accessible={false} />
            <Animated.View style={[styles.map, { width, height }, camera.style]} pointerEvents="box-none">
              <Drawn camera={camera} model={model} onPick={(id) => isPress() && onPick(id)} onMenu={onMenu} onProject={onProject} />
            </Animated.View>
          </View>
        </GestureDetector>
        <ZoomBar camera={camera} map={model.layout} />
        {model.layout.cards.length && camera.view.width ? <MiniMap layout={model.layout} camera={camera} isWide={isWide} covered={covered} /> : null}
      </View>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stage: { flex: 1, overflow: 'hidden', backgroundColor: colors.background },
  map: { position: 'absolute', left: 0, top: 0, transformOrigin: 'left top' },
});
