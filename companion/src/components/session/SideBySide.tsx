// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { StyleSheet, View } from 'react-native';

import { SessionColumn } from '@/components/session/SessionColumn';
import { isDuoModel, useHinge } from '@/layout/hinge';
import { AreaWidth, useAreaWidth } from '@/layout/size';
import { useBeside } from '@/split/useBeside';
import { colors } from '@/theme';

/** The two sides of a screen with two sessions, by name. */
export type Sides = { left: string; right: string };

/**
 * Two sessions together, one a side: on a Surface Duo a screen each, with nothing under the hinge, on a tablet two halves
 * of the workspace. "Open beside" in a side's menu puts another session on the other side; One session closes that side.
 */
export function SideBySide({ left, right, shown, onScreen, onChange, onSingle }: Sides & { shown: boolean; onScreen: boolean; onChange: (sides: Sides) => void; onSingle: (id: string) => void }) {
  const hinge = useHinge();
  const area = useAreaWidth();
  const duo = isDuoModel() && !!hinge;
  const widths = duo ? { left: hinge.x, gap: hinge.width, right: area - hinge.x - hinge.width } : { left: (area - 1) / 2, gap: 1, right: (area - 1) / 2 };
  const besideLeft = useBeside(left, (other) => onChange({ left, right: other }));
  const besideRight = useBeside(right, (other) => onChange({ left: other, right }));
  const single = (keep: string) => ({ label: 'One session', hint: 'close the other side', onPress: () => onSingle(keep) });
  return (
    <View style={styles.row}>
      <AreaWidth.Provider value={widths.left}>
        <View style={{ width: widths.left }}>
          <SessionColumn key={left} id={left} back shown={shown} onScreen={onScreen} options={[single(left), ...besideLeft.options]} onOpen={(id) => onChange({ left: id, right })} onIdChange={(id) => onChange({ left: id, right })} />
        </View>
      </AreaWidth.Provider>
      <View style={[{ width: widths.gap }, !duo && styles.line]} />
      <AreaWidth.Provider value={widths.right}>
        <View style={{ width: widths.right }}>
          <SessionColumn key={right} id={right} back={false} shown={shown} onScreen={onScreen} options={[single(right), ...besideRight.options]} onOpen={(id) => onChange({ left, right: id })} onIdChange={(id) => onChange({ left, right: id })} />
        </View>
      </AreaWidth.Provider>
      {besideLeft.sheet}
      {besideRight.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: 'row', backgroundColor: colors.background },
  line: { backgroundColor: colors.border },
});
