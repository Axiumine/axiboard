// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { LINE_STYLES } from '@/components/git/diff-style';
import { DiffLines } from '@/components/git/DiffLines';
import type { DiffLine } from '@/git/model';
import { splitRows } from '@/git/split-rows';
import { useTwoPanes } from '@/layout/hinge';
import { useAreaWidth } from '@/layout/size';
import { ON_COMPUTER } from '@/shell/words';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { colors, spacing } from '@/theme';

/** Narrower than this two columns of code cannot be read. */
const ROOM = 500;

type Props = { lines: DiffLine[]; filename?: string; style: StyleProp<TextStyle>; contentStyle?: StyleProp<ViewStyle>; scrollStyle?: StyleProp<ViewStyle> };

/** Side by side on a computer, a tablet and two screens with the room for it, unless line by line was chosen there; a phone reads line by line. */
function useSplit() {
  const big = useTwoPanes() || ON_COMPUTER;
  const room = useAreaWidth() >= ROOM;
  const [chosen, setChosen] = useState(() => loadPrefs().diffLineByLine !== true);
  const choose = (split: boolean) => {
    setChosen(split);
    savePrefs({ diffLineByLine: !split });
  };
  return { can: big && room, split: big && room && chosen, choose };
}

/** A diff's lines, side by side or one under the other, with the choice between the two where both fit. */
export function DiffBody({ lines, filename, style, contentStyle, scrollStyle }: Props) {
  const { can, split, choose } = useSplit();
  return (
    <View>
      {can ? (
        <View style={styles.choice} accessibilityRole="tablist">
          {([true, false] as const).map((side) => (
            <Pressable key={String(side)} onPress={() => choose(side)} style={[styles.way, split === side && styles.on]} accessibilityRole="tab" accessibilityState={{ selected: split === side }}>
              <Text style={[styles.wayText, split === side && styles.onText]}>{side ? 'Split' : 'Unified'}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {split ? (
        <Sides lines={lines} style={style} />
      ) : (
        <ScrollView horizontal style={scrollStyle} contentContainerStyle={contentStyle}>
          <View>
            <DiffLines lines={lines} filename={filename} style={style} />
          </View>
        </ScrollView>
      )}
    </View>
  );
}

/** Two columns that wrap their lines, so that the two sides of a row stay beside each other. */
function Sides({ lines, style }: { lines: DiffLine[]; style: StyleProp<TextStyle> }) {
  const side = (line: DiffLine | null) => <Text style={[style, styles.side, line ? LINE_STYLES[line.kind] : styles.none]}>{line?.text || ' '}</Text>;
  return splitRows(lines).map((row, i) =>
    row.kind === 'both' ? (
      <Text key={i} style={[style, LINE_STYLES[row.line.kind]]}>
        {row.line.text || ' '}
      </Text>
    ) : (
      <View key={i} style={styles.pair}>
        {side(row.left)}
        <View style={styles.rule} />
        {side(row.right)}
      </View>
    ),
  );
}

const styles = StyleSheet.create({
  choice: { flexDirection: 'row', alignSelf: 'flex-end', gap: 2, marginHorizontal: spacing.md, marginVertical: spacing.xs },
  way: { minHeight: 32, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: 6 },
  on: { backgroundColor: colors.raised },
  wayText: { color: colors.textDim, fontSize: 12 },
  onText: { color: colors.text, fontWeight: '600' },
  pair: { flexDirection: 'row', alignItems: 'stretch' },
  side: { flex: 1, flexBasis: 0 },
  none: { backgroundColor: 'rgba(128,128,150,0.06)' },
  rule: { width: StyleSheet.hairlineWidth, backgroundColor: colors.border },
});
