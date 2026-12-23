// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';

import { wholeText } from './explain';

type WholeProps = {
  /** The widget's. */
  title: string;
  /** All that is said here, which a screen reader reads; '' while there is nothing. */
  text: string;
  /** It may have no room, and then a long press shows it. */
  isCut: boolean;
  style?: StyleProp<ViewStyle>;
  /** A screen reader is told of it elsewhere. */
  isHidden?: boolean;
  children: ReactNode;
};

/** A part of a card that is only read. */
export function Whole({ title, text, isCut, style, isHidden = false, children }: WholeProps) {
  if (!text) return <View style={style}>{children}</View>;
  if (!isCut) return <View style={style} accessible={!isHidden} accessibilityLabel={text} aria-hidden={isHidden}>{children}</View>;
  // Out of the way of the Tab key: there is nothing to do here with the keyboard.
  return <Pressable style={style} tabIndex={-1} accessibilityLabel={text} aria-hidden={isHidden} {...wholeText(title, text)}>{children}</Pressable>;
}
