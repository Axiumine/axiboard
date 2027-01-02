// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Image, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme';

/** Who wrote something, as the picture of the account (at its address, or whole), or the first letter of its name. */
export function Avatar({ login, url, size = 22 }: { login: string; url: string | null; size?: number }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (url?.startsWith('data:image/')) return <Image source={{ uri: url }} style={[styles.picture, shape]} accessibilityIgnoresInvertColors />;
  if (url && /^https:\/\//i.test(url)) {
    return <Image source={{ uri: `${url}${url.includes('?') ? '&' : '?'}s=${size * 3}` }} style={[styles.picture, shape]} accessibilityIgnoresInvertColors />;
  }
  return (
    <View style={[styles.none, shape]}>
      <Text style={styles.letter}>{(login || '?').slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  picture: { backgroundColor: colors.raised },
  none: { backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  letter: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
});
