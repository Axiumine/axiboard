// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, Text, View } from 'react-native';

import type { EditState } from '@axiboard/shared/overview/edit-store';

/** Says each step to a screen reader, once: a page says what changes in here, and the same words twice are said twice. */
export function Announcer({ last: { turn, text } }: { last: EditState['last'] }) {
  return (
    <View style={styles.hidden} aria-live="polite">
      <Text key={turn}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({ hidden: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } });
