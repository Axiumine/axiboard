// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { showSystemColors } from '@/app-theme/system';
import { ConnectionBanner } from '@/components/ConnectionBanner';
import { DownloadBar } from '@/components/files/DownloadBar';
import { useDownload } from '@/files/download';
import { needShell } from '@/shell/shell';
import { useConnection } from '@/store/connection';
import { colors } from '@/theme';

/** On a computer a window of its own is a page apart: it has its own connection to say something about, and its own transfers. */
export function WindowFrame({ title, children }: { title: string; children: ReactNode }) {
  const loaded = useConnection((s) => s.loaded);
  const paired = useConnection((s) => !!s.desktop);
  const problem = useConnection((s) => s.unreadable);
  const downloading = useDownload((s) => !!s.current);
  useEffect(() => { needShell().windows.setTitle(title); }, [title]);
  // The scroll bars and fields the system draws, as ThemeSync does in the main window.
  useEffect(() => { showSystemColors(); }, []);
  if (!paired) {
    return (
      <View style={styles.center}>
        {loaded || problem ? <Text style={styles.text}>{problem ?? 'No computer is paired. Pair with one in the main window.'}</Text> : <ActivityIndicator color={colors.accent} />}
      </View>
    );
  }
  return (
    <View style={styles.fill}>
      <ConnectionBanner />
      <View style={styles.fill}>{children}</View>
      {downloading ? <DownloadBar /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.background },
  text: { color: colors.textDim, fontSize: 15, textAlign: 'center' },
});
