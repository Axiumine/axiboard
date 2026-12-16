// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { paint } from '@/app-theme/active';
import type { DiskRow } from '@axiboard/shared/disk-tree';
import { donutPaths, formatPercent, type Slice } from '@axiboard/shared/usage-chart';
import { colors, spacing } from '@/theme';

const SIZE = 120;
const THICKNESS = 14;

/** What opens under the legend's rows: by slice, then by the id each row opens (shared/disk-tree.ts). */
export type Details<O> = {
  /** The rows under a slice, or null when it has none. */
  rows: (slice: Slice<O>) => DiskRow[] | null;
  open: ReadonlySet<string>;
  toggle: (id: string) => void;
};

/**
 * A ring and its legend, as the desktop's Task Manager draws them
 * (usage-chart.js). Tapping a slice or a legend row lights both and shows that
 * slice in the middle; tapping it again goes back to `center`. A row with
 * details (a project's folders) opens under itself, and so does each of those
 * that has more in it.
 */
export function UsageDonut<O>({
  slices,
  total,
  format,
  center,
  label,
  details,
  stacked,
  footer,
}: {
  slices: Slice<O>[];
  total: number;
  format: (bytes: number) => string;
  center: { big: string; small: string };
  label: string;
  details?: Details<O>;
  /** The legend under the ring, over the whole width: for names that go deep. */
  stacked?: boolean;
  footer?: ReactNode;
}) {
  const [active, setActive] = useState<string | null>(null);
  const byKey = new Map(slices.map((slice) => [slice.key, slice]));
  const pointed = active ? byKey.get(active) ?? null : null;
  const shown = (slice: Slice<O>) => slice.display ?? slice.bytes;
  const share = (bytes: number) => formatPercent(bytes, total);
  const point = (key: string) => setActive((current) => (current === key ? null : key));

  const paths = donutPaths(slices, { size: SIZE, thickness: THICKNESS });

  return (
    <View style={stacked ? styles.stacked : [styles.wrap, !!details?.open.size && styles.wrapOpen]}>
      <View style={styles.ring} accessible accessibilityRole="image" accessibilityLabel={label}>
        <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          {paths.map(({ key, d }) => (
            <Path
              key={key}
              d={d}
              fill={paint(byKey.get(key)?.color ?? '')}
              opacity={active && active !== key ? 0.35 : 1}
              onPress={() => point(key)}
            />
          ))}
        </Svg>
        <View style={styles.center} pointerEvents="none">
          <Text style={styles.big} numberOfLines={1} adjustsFontSizeToFit>{pointed ? format(shown(pointed)) : center.big}</Text>
          <Text style={styles.small} numberOfLines={2}>{pointed ? `${pointed.label} · ${share(shown(pointed))}` : center.small}</Text>
        </View>
      </View>
      <View style={stacked ? styles.legendStacked : styles.legend}>
        {slices.map((slice) => {
          const rows = details?.rows(slice) ?? null;
          const id = `disk:${slice.key}`;
          const isOpen = !!rows && !!details?.open.has(id);
          const dim = !!active && active !== slice.key;
          const shared = slice.display != null && slice.display > slice.bytes;
          return (
            <View key={slice.key}>
              <Pressable
                onPress={() => { point(slice.key); if (rows) details?.toggle(id); }}
                accessibilityRole="button"
                accessibilityState={rows ? { expanded: isOpen, selected: active === slice.key } : { selected: active === slice.key }}
                accessibilityLabel={`${slice.label}, ${format(shown(slice))}, ${share(shown(slice))}${shared ? ', part of it shared with another project' : ''}`}
                style={({ pressed }) => [styles.row, active === slice.key && styles.rowActive, dim && styles.rowDim, pressed && styles.pressed]}
              >
                <View style={[styles.dot, { backgroundColor: paint(slice.color) }]} />
                {rows ? <Ionicons name={isOpen ? 'chevron-down' : 'chevron-forward'} size={11} color={colors.textFaint} /> : null}
                <Text style={styles.name} numberOfLines={1}>
                  {slice.label}
                  {shared ? <Text style={styles.tag}>{'  shared'}</Text> : null}
                </Text>
                <Text style={styles.value}>{format(shown(slice))}</Text>
                <Text style={styles.share}>{share(shown(slice))}</Text>
              </Pressable>
              {isOpen ? rows!.map((row) => <SubRow key={row.key} row={row} format={format} onToggle={details!.toggle} />) : null}
            </View>
          );
        })}
        {footer}
      </View>
    </View>
  );
}

const INDENT = 14;
const INDENT_STEP = 12;

/** A row under a slice: one that opens has a chevron, and a tap opens it. */
function SubRow({ row, format, onToggle }: { row: DiskRow; format: (bytes: number) => string; onToggle: (id: string) => void }) {
  const { name, note, depth, opens, open } = row;
  const value = row.bytes === undefined ? '' : row.bytes === null ? '—' : format(row.bytes);
  const body = (
    <>
      <View style={styles.subChevron}>
        {opens ? <Ionicons name={open ? 'chevron-down' : 'chevron-forward'} size={11} color={colors.textFaint} /> : null}
      </View>
      <Text style={styles.subName} numberOfLines={1}>
        {name}
        {note ? <Text style={styles.subNote}>{`  ${note}`}</Text> : null}
      </Text>
      <Text style={styles.subValue}>{value}</Text>
    </>
  );
  const indent = { paddingLeft: INDENT + depth * INDENT_STEP };
  if (!opens) return <View style={[styles.sub, indent]}>{body}</View>;
  return (
    <Pressable
      onPress={() => onToggle(opens)}
      style={({ pressed }) => [styles.sub, indent, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={[name, value, note].filter(Boolean).join(', ')}
    >
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm },
  // The ring stays at the top while the legend grows with what is opened in it.
  wrapOpen: { alignItems: 'flex-start' },
  stacked: { gap: spacing.md, marginTop: spacing.sm, alignItems: 'center' },
  legendStacked: { alignSelf: 'stretch', gap: 1 },
  ring: { width: SIZE, height: SIZE },
  center: { position: 'absolute', top: 22, left: 22, right: 22, bottom: 22, alignItems: 'center', justifyContent: 'center' },
  big: { color: colors.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  small: { color: colors.textDim, fontSize: 10.5, textAlign: 'center', marginTop: 1 },
  legend: { flex: 1, minWidth: 0, gap: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 6 },
  rowActive: { backgroundColor: 'rgba(255,255,255,0.06)' },
  rowDim: { opacity: 0.55 },
  pressed: { opacity: 0.6 },
  dot: { width: 8, height: 8, borderRadius: 2 },
  name: { flex: 1, minWidth: 0, color: colors.text, fontSize: 12.5 },
  tag: { color: colors.textFaint, fontSize: 10.5 },
  value: { color: colors.text, fontSize: 12.5, fontVariant: ['tabular-nums'] },
  share: { width: 40, textAlign: 'right', color: colors.textFaint, fontSize: 11.5, fontVariant: ['tabular-nums'] },
  sub: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 6, paddingVertical: 7, borderRadius: 6 },
  subChevron: { width: 11 },
  subName: { flex: 1, minWidth: 0, color: colors.textDim, fontSize: 11.5 },
  subNote: { color: colors.textFaint, fontSize: 10.5 },
  subValue: { color: colors.textDim, fontSize: 11.5, fontVariant: ['tabular-nums'] },
});
