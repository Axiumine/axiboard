// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small map in the corner: always all of the map, with a frame on what is in sight. A tap or a drag on it moves the
// map there. Who hears the screen, or moves with the keys, has the cards themselves.
import { memo, useMemo, useSyncExternalStore } from 'react';
import { StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Rect } from 'react-native-svg';

import { MAP_PALETTE, MAP_STATE_COLORS } from '@/session-map/palette';
import { ON_COMPUTER } from '@/shell/words';
import { colors, spacing } from '@/theme';
import type { MapLayout } from '@axiboard/shared/session-map/layout';
import { miniMap, miniSight, sightAt, type MiniMap as Mini, type MiniMark } from '@axiboard/shared/session-map/mini-map';
import type { MapCamera } from './useCamera';

/** The room it takes, as on the desktop; less on a phone. */
const MOST = { width: 190, height: 150 };
const MOST_ON_PHONE = { width: 120, height: 96 };
const PAD = 5;
/** What the zoom buttons take at the foot: where both do not fit side by side, it goes above them. */
const BUTTONS = { width: ON_COMPUTER ? 160 : 210, height: ON_COMPUTER ? 36 : 50 };

const fillOf = (kind: MiniMark['kind']): string => {
  if (kind === 'question') return MAP_PALETTE.asked;
  return kind === 'thing' ? MAP_PALETTE.made : MAP_STATE_COLORS[kind];
};
const opacityOf = ({ kind, isDimmed }: MiniMark): number => {
  if (isDimmed) return 0.22;
  return kind === 'thing' ? 0.6 : 1;
};

/** They change with the map, not with what is in sight of it. */
const Marks = memo(function Marks({ marks }: { marks: readonly MiniMark[] }) {
  return (
    <>
      {marks.map((mark) => (
        <Rect key={mark.id} x={mark.x} y={mark.y} width={mark.width} height={mark.height} rx={1} fill={fillOf(mark.kind)} opacity={opacityOf(mark)} />
      ))}
    </>
  );
});

/** The frame, and it alone, is drawn again at each move. */
function Sight({ mini, camera }: { mini: Mini; camera: MapCamera }) {
  const now = useSyncExternalStore(camera.subscribe, camera.current);
  return <Rect {...miniSight(mini, now, camera.view)} rx={2} fill="rgba(128,136,255,0.16)" stroke={colors.accent} strokeWidth={1.5} />;
}

type Props = { layout: MapLayout; camera: MapCamera; isWide: boolean; covered: number };

export function MiniMap({ layout, camera, isWide, covered }: Props) {
  const insets = useSafeAreaInsets();
  const mini = useMemo(() => miniMap(layout, isWide ? MOST : MOST_ON_PHONE), [layout, isWide]);
  const { view } = camera;
  const isBeside = view.width - mini.width - 2 * PAD >= BUTTONS.width + 2 * spacing.sm;
  // Above the sheet of the details, above the buttons, or at the foot, clear of the system's bar.
  const foot = covered || insets.bottom + (isBeside ? 0 : BUTTONS.height);
  const show = ({ nativeEvent: { locationX, locationY } }: GestureResponderEvent, isOver: boolean) => camera.move(sightAt(mini, { x: locationX - PAD, y: locationY - PAD }, camera.current().zoom, view), isOver);
  return (
    <View
      testID="mini-map"
      style={[styles.box, { left: insets.left + spacing.sm, bottom: foot + spacing.sm }]}
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => show(event, false)}
      onResponderMove={(event) => show(event, false)}
      onResponderRelease={() => camera.settle()}
      onResponderTerminate={() => camera.settle()}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {/* The touch is measured on the box: nothing in it takes one. */}
      <View pointerEvents="none">
        <Svg width={mini.width} height={mini.height}>
          <Marks marks={mini.marks} />
          <Sight mini={mini} camera={camera} />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', padding: PAD, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
});
