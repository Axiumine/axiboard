// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { createElement, type ComponentType } from 'react';
import type { SwitchProps } from 'react-native';
// @ts-expect-error: react-native-web ships no types.
import WebSwitch from 'react-native-web/dist/exports/Switch';

import { colors } from '@/theme';

// Switch on a computer: a phone's system draws the track of one that is off;
// react-native-web draws none unless told its colour.

type Props = SwitchProps & { activeThumbColor?: string };

export default function Switch({ trackColor, ...props }: Props) {
  return createElement(WebSwitch as ComponentType<Props>, {
    ...props,
    thumbColor: '#ffffff',
    activeThumbColor: '#ffffff',
    trackColor: { false: 'rgba(128,128,150,0.35)', true: trackColor?.true || colors.accent },
  });
}
