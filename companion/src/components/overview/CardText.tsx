// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ComponentProps } from 'react';
import { StyleSheet, Text } from 'react-native';

import { useCardScale } from '@/overview/fit';

/**
 * The text of a card, and its line, as big as the phone asks for. The card does it and not the system, which would not say
 * by how much: a card has as many lines as its height holds (overview/fit).
 */
export function CardText({ style, ...props }: ComponentProps<typeof Text>) {
  const { font, line } = useCardScale();
  const { fontSize, lineHeight } = StyleSheet.flatten(style) ?? {};
  return <Text allowFontScaling={false} style={[style, fontSize !== undefined && { fontSize: font(fontSize) }, lineHeight !== undefined && { lineHeight: line(lineHeight) }]} {...props} />;
}
