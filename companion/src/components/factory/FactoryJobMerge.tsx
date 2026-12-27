// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { mono } from '@/components/git/diff-style';
import { colors, spacing } from '@/theme';
import { FactoryButton } from './FactoryButton';

/** What a job of a folder without GitHub waits for: the user merges its branch by hand. The note says how, and copies the command. */
export function FactoryJobMerge({ hint }: { hint: { text: string; command: string } }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    Clipboard.setStringAsync(hint.command).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <View style={styles.box}>
      <Text style={styles.text}>{hint.text}</Text>
      <Text style={styles.command} selectable>
        {hint.command}
      </Text>
      <FactoryButton label={copied ? 'Copied' : 'Copy command'} onPress={copy} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs, alignItems: 'flex-start', paddingVertical: spacing.xs },
  text: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  command: { color: colors.text, fontSize: 12, fontFamily: mono },
});
