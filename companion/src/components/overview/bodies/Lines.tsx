// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Fragment } from 'react';
import { StyleSheet } from 'react-native';

import { useCardScale } from '@/overview/fit';
import { colors } from '@/theme';
import { CardText } from '../CardText';
import { Whole } from '../Whole';

const LINE = 21;
/** How much of a line a text surely has: it ends before a word that has no room. */
const FULL = 0.85;

type LinesProps = { lines: readonly { text: string; strong?: boolean }[]; title: string; height: number; width: number };

/** Lines: a text, cut after its last whole line that fits. */
export function Lines({ lines, title, height, width }: LinesProps) {
  const { line, widthOf } = useCardScale();
  const most = Math.max(1, Math.floor(height / line(LINE)));
  const needed = lines.reduce((sum, { text }) => sum + Math.max(1, Math.ceil(widthOf(text, 14) / (width * FULL))), 0);
  return (
    <Whole title={title} text={lines.map(({ text }) => text).join('\n')} isCut={needed > most}>
      <CardText style={styles.text} numberOfLines={most}>
        {/* The lines of a text have no name of their own, and may repeat. */}
        {lines.map(({ text, strong }, index) => (
          <Fragment key={index}>
            {index ? '\n' : ''}
            <CardText style={strong ? styles.strong : null}>{text}</CardText>
          </Fragment>
        ))}
      </CardText>
    </Whole>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.textDim, fontSize: 15, lineHeight: LINE },
  strong: { color: colors.text, fontWeight: '600' },
});
