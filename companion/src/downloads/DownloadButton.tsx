// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { colors } from '@/theme';
import type { PreparedDownload } from '@axiboard/shared/remote/dto-downloads';
import { downloadPrepared } from './prepared';

/** A button that downloads a file the computer writes, spinning until it has been handed over. */
export function DownloadButton({ prepare, accessibilityLabel, label, style, textStyle, size = 14 }: {
  prepare: () => Promise<PreparedDownload>;
  accessibilityLabel: string;
  label?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  size?: number;
}) {
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    await downloadPrepared(prepare);
    setBusy(false);
  };
  return (
    <Pressable onPress={press} disabled={busy} hitSlop={6} style={style} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ busy }}>
      {busy ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="download-outline" size={size} color={colors.textDim} />}
      {label ? <Text style={textStyle}>{label}</Text> : null}
    </Pressable>
  );
}
