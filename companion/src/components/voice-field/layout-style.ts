// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

// A field with a microphone is two views in the place of one: the outer has its place among the others, the inner its look.

const PLACE = new Set<keyof TextStyle>([
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'alignSelf',
  'width',
  'minWidth',
  'maxWidth',
  'margin',
  'marginHorizontal',
  'marginVertical',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginStart',
  'marginEnd',
  'position',
  'top',
  'bottom',
  'left',
  'right',
  'start',
  'end',
  'zIndex',
]);

/** A field's style, parted in where it stands and how it looks. */
export function partStyle(style: StyleProp<TextStyle>): { place: ViewStyle; look: TextStyle } {
  const entries = Object.entries(StyleSheet.flatten(style) ?? {});
  const isPlace = ([name]: [string, unknown]) => PLACE.has(name as keyof TextStyle);
  return { place: Object.fromEntries(entries.filter(isPlace)), look: Object.fromEntries(entries.filter((entry) => !isPlace(entry))) };
}
