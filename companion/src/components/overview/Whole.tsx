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
  /** A screen reader is told that it is over what follows it. */
  isHeading?: boolean;
  children: ReactNode;
};

/** A part of a card that is only read. */
export function Whole({ title, text, isCut, style, isHidden = false, isHeading = false, children }: WholeProps) {
  const role = isHeading ? { accessibilityRole: 'header' as const } : null;
  if (!text) return <View style={style}>{children}</View>;
  if (!isCut)
    return (
      <View style={style} accessible={!isHidden} accessibilityLabel={text} aria-hidden={isHidden} {...role}>
        {children}
      </View>
    );
  // Out of the way of the Tab key: there is nothing to do here with the keyboard.
  return (
    <Pressable style={style} tabIndex={-1} accessibilityLabel={text} aria-hidden={isHidden} {...role} {...wholeText(title, text)}>
      {children}
    </Pressable>
  );
}
