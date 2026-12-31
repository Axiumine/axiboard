// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { PixelRatio, StyleSheet, View, type DimensionValue } from 'react-native';
import Svg, { Text as SvgText } from 'react-native-svg';

import { FIGURE, figureShape } from '@axiboard/shared/icon-figure';

/** What the number's drawing is wider than the number is counted to be: the phone's own font may have wider digits, and a drawing cuts what leaves it. */
const SLACK = 1.3;

/** An upright strip of the icon, from its top down to `height`; the rest of it is cut away. */
function Strip({ size, left, width, height, children }: { size: number; left: number; width: number; height: DimensionValue; children: ReactNode }) {
  return (
    <View style={[styles.strip, { left, width, height }]}>
      <View style={{ width: size, marginLeft: -left }}>{children}</View>
    </View>
  );
}

/**
 * An icon with a number in its lower part, as the desktop's sidebar has them:
 * the icon opens behind the digits, as wide as they are. The number takes no
 * room of its own, and a long one, such as the version, comes out of the icon
 * at both sides. It has the colour of a lit icon (`litColor`), a little fainter
 * until this one is `lit`.
 * A screen reader hears the button's name alone.
 */
export function NumberIcon({ name, size, color, lit, litColor, text, glyph }: { name: ComponentProps<typeof Ionicons>['name']; size: number; color: string; lit: boolean; litColor: string; text?: string; glyph?: ((size: number, color: string) => ReactNode) | undefined }) {
  // `glyph` draws the icon in place of the font's.
  const icon = glyph ? glyph(size, color) : <Ionicons name={name} size={size} color={color} />;
  if (!text) return <>{icon}</>;
  const { width, side } = figureShape(text);
  const edge = PixelRatio.roundToNearestPixel(side * size);
  const wide = Math.max(1, width * SLACK);
  return (
    <View>
      {/* Not seen: it keeps the room the icon has beside the others, whose line is taller than its size. */}
      <View style={styles.room}>{icon}</View>
      <Strip size={size} left={edge} width={size - 2 * edge} height={`${(FIGURE.top / FIGURE.box) * 100}%`}>
        {icon}
      </Strip>
      {edge > 0 && (
        <Strip size={size} left={0} width={edge} height="100%">
          {icon}
        </Strip>
      )}
      {edge > 0 && (
        <Strip size={size} left={size - edge} width={edge} height="100%">
          {icon}
        </Strip>
      )}
      <View style={[styles.number, { left: (size * (1 - wide)) / 2, width: size * wide }, !lit && styles.faint]} aria-hidden>
        <Svg width={size * wide} height={size} viewBox={`0 0 ${FIGURE.box * wide} ${FIGURE.box}`}>
          <SvgText x={(FIGURE.box * wide) / 2} y={FIGURE.baseline} fill={lit ? color : litColor} fontFamily="System" fontSize={FIGURE.fontSize} fontWeight="700" textAnchor="middle">
            {text}
          </SvgText>
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  room: { opacity: 0 },
  strip: { position: 'absolute', top: 0, overflow: 'hidden' },
  number: { position: 'absolute', top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  faint: { opacity: 0.8 },
});
