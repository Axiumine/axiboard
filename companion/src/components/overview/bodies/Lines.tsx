// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Fragment } from 'react';
import { StyleSheet } from 'react-native';

import { colors } from '@/theme';
import { CardText } from '../CardText';

const LINE = 21;

/** Lines: a text, cut after its last whole line that fits. */
export function Lines({ lines, height }: { lines: readonly { text: string; strong?: boolean }[]; height: number }) {
  return (
    <CardText style={styles.text} numberOfLines={Math.max(1, Math.floor(height / LINE))}>
      {/* The lines of a text have no name of their own, and may repeat. */}
      {lines.map(({ text, strong }, index) => <Fragment key={index}>{index ? '\n' : ''}<CardText style={strong ? styles.strong : null}>{text}</CardText></Fragment>)}
    </CardText>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.textDim, fontSize: 14, lineHeight: LINE },
  strong: { color: colors.text, fontWeight: '600' },
});
