// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createElement, type ComponentType, type MouseEvent } from 'react';
import type { GestureResponderEvent, PressableProps } from 'react-native';
// @ts-expect-error: react-native-web ships no types.
import WebPressable from 'react-native-web/dist/exports/Pressable';

// Pressable on a computer: a right click does what a long press does on a
// phone (react-native-web only does so for a finger).

type WebProps = PressableProps & { onContextMenu?: (event: MouseEvent) => void };

export default function Pressable(props: WebProps) {
  const { onLongPress, disabled, onContextMenu } = props;
  return createElement(WebPressable as ComponentType<WebProps>, {
    ...props,
    onContextMenu: (event) => {
      if (onLongPress && !disabled) {
        event.preventDefault();
        event.stopPropagation();
        onLongPress(event as unknown as GestureResponderEvent);
      }
      onContextMenu?.(event);
    },
  });
}
