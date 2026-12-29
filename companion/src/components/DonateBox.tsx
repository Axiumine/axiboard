// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { StyleProp, ViewStyle } from 'react-native';

/**
 * The donation box is a computer's alone (DonateBox.web.tsx, Axiboard Remote): Google Play and the App Store do not allow
 * one in the phone app, so there it is nothing, and the phone's build carries no words of it.
 */
export function DonateBox(_: { onClose?: () => void; style?: StyleProp<ViewStyle> }) {
  return null;
}
