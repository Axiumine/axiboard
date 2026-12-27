// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { withoutFolders, type OpenDiskTree } from '@/processes/disk-tree';
import { diskFill, formatDisk, formatPercent, type Disk } from '@/processes/model';
import type { Card } from '@/processes/page';
import { diskSliceRows } from '@axiboard/shared/disk-tree';
import { withGraphs } from '@axiboard/shared/graph-groups';
import { diskSlices, type ProjectDiskUsage, type Slice } from '@axiboard/shared/usage-chart';
import { colors, spacing } from '@/theme';
import { CardHead, percent } from './parts';
import { UsageDonut } from './UsageDonut';

const LEVEL_COLORS = { low: colors.accent, mid: colors.attention, high: colors.danger } as const;

/** "just now", "12 min ago", "2 h ago". */
function agoText(at: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

type Props = {
  disks: Disk[];
  platform: string;
  projects: ProjectDiskUsage | null;
  /** What the code graphs take together; null when the computer does not say. */
  graphBytes: number | null;
  /** What is open under the ring: the page's, so it stays when the card fills the page. */
  tree: OpenDiskTree;
  full: boolean;
  onFill: (card: Card) => void;
  onMeasure: () => void;
};

/**
 * The disk of home and the projects as a ring, as on the desktop: used / size,
 * each project when the computer measured them, the code graphs, other files
 * and free. A project opens to its folders and "Other files" to the disk;
 * every folder in them opens to its largest entries, and "N more" to the next
 * ones. Any other disk is below, as a line and a bar.
 */
export function DisksCard({ disks, platform, projects, graphBytes, tree, full, onFill, onMeasure }: Props) {
  const [main, ...others] = disks;
  const ring = useMemo(() => diskSlices(main, { projects: projects?.projects ?? null }), [main, projects]);
  const slices = useMemo(() => withGraphs(ring.slices, graphBytes), [ring, graphBytes]);
  const used = Math.max(0, main.totalBytes - main.freeBytes);
  const format = (bytes: number) => formatDisk(bytes, platform);
  const rows = (slice: Slice) => {
    const found = diskSliceRows(slice, tree.view);
    return found && !tree.lists ? withoutFolders(found) : found;
  };
  const level = ring.level === 'high' ? 'Almost full' : ring.level === 'mid' ? 'Low on space' : null;
  return (
    <View style={styles.card}>
      <CardHead card="disk" title={disks.length > 1 ? `Disk · ${disks.length} disks` : 'Disk'} full={full} onFill={onFill} />
      <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>
        {format(used)}
        <Text style={styles.unit}>
          {' / '}
          {format(main.totalBytes)}
        </Text>
      </Text>
      <Text style={styles.key}>used / size</Text>
      <UsageDonut
        slices={slices}
        total={main.totalBytes}
        format={format}
        center={{ big: formatPercent(used, main.totalBytes) || '—', small: 'used' }}
        label={`${main.name}: ${format(used)} used of ${format(main.totalBytes)}, ${format(main.freeBytes)} free`}
        details={{ rows, open: tree.view.open, toggle: tree.toggle }}
        stacked={full}
      />
      <Text style={styles.hint}>
        {format(main.freeBytes)} free on {main.name}
        {level ? <Text style={[styles.low, ring.level === 'high' && styles.lowHigh]}>{` · ${level}`}</Text> : null}
      </Text>
      <Measured projects={projects} onMeasure={onMeasure} />
      {others.map((disk) => (
        <OtherDisk key={disk.mount} disk={disk} platform={platform} />
      ))}
    </View>
  );
}

/** When the projects were measured, and "Measure again". */
function Measured({ projects, onMeasure }: { projects: ProjectDiskUsage | null; onMeasure: () => void }) {
  if (projects?.measuring) {
    return <Text style={styles.hint}>{projects.projects ? 'Measuring the projects again…' : 'Measuring the projects (their folder and attached folders)…'}</Text>;
  }
  if (!projects?.measuredAt) return null;
  return (
    <View style={styles.measureLine}>
      <Text style={styles.hint}>Projects measured {agoText(projects.measuredAt)} · </Text>
      <Pressable onPress={onMeasure} accessibilityRole="button" hitSlop={8} style={({ pressed }) => pressed && styles.pressed}>
        <Text style={styles.link}>Measure again</Text>
      </Pressable>
    </View>
  );
}

function OtherDisk({ disk, platform }: { disk: Disk; platform: string }) {
  const fill = diskFill(disk);
  return (
    <View style={styles.disk} accessible accessibilityLabel={`${disk.name}: ${formatDisk(disk.freeBytes, platform)} free of ${formatDisk(disk.totalBytes, platform)}`}>
      <Text style={styles.diskName} numberOfLines={1}>
        {disk.name}
      </Text>
      <Text style={styles.hint}>
        <Text style={styles.diskFree}>{formatDisk(disk.freeBytes, platform)} free</Text> of {formatDisk(disk.totalBytes, platform)} · {Math.round(fill.used * 100)}% used
      </Text>
      <View style={styles.meter}>
        <View style={[styles.fill, { width: percent(fill.used), backgroundColor: LEVEL_COLORS[fill.level] }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 12, padding: spacing.md, gap: 4 },
  value: { color: colors.text, fontSize: 26, fontWeight: '700' },
  unit: { color: colors.textDim, fontSize: 15, fontWeight: '500' },
  key: { color: colors.textFaint, fontSize: 11.5 },
  hint: { color: colors.textDim, fontSize: 12 },
  low: { color: colors.attention, fontWeight: '600' },
  lowHigh: { color: colors.danger },
  measureLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  link: { color: colors.accent, fontSize: 12, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  disk: { gap: 3, marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  diskName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  diskFree: { color: colors.text, fontWeight: '600' },
  meter: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.06)', overflow: 'hidden', marginVertical: 4 },
  fill: { height: '100%', borderRadius: 3 },
});
