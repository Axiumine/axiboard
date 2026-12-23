// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ComponentProps } from 'react';
import { StyleSheet, Text } from 'react-native';

import { useTextScale } from '@/layout/size';
import { MOST_TEXT_SCALE } from '@/overview/fit';

/**
 * The text of a card, bigger when the phone asks for it, as far as its line has room. A card has as many lines as its height
 * holds (overview/fit), so the lines keep their height: the scaling of the system would make them higher too.
 */
export function CardText({ style, ...props }: ComponentProps<typeof Text>) {
  const scale = Math.min(useTextScale(), MOST_TEXT_SCALE);
  const { fontSize } = StyleSheet.flatten(style) ?? {};
  return <Text allowFontScaling={false} style={fontSize && scale !== 1 ? [style, { fontSize: fontSize * scale }] : style} {...props} />;
}
