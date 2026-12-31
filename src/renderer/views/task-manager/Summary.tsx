// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's two cards (summaryHtml and disksHtml in
// process-viewer.js): memory, with its ring of the app, the largest sessions
// and tasks, other apps and free; the first disk, with its ring of the
// projects; any other disk as a bar.
import * as React from 'react';
import { present } from '../../../common/present';
import { legacy } from './legacy';
import { ownerKey } from './controller';
import { CHEVRON } from './chevron';
import { diskDetails } from './DiskRows';
import type * as UsageChartModule from '../../../../shared/src/usage-chart';
import type { Snapshot } from './controller';
import type { Owner, ProcessUsage } from './types';
import { usePainter } from '../../theme/react';

type AnySlice = UsageChartModule.Slice<Owner> | UsageChartModule.Slice;

/** Disk sizes as the system shows them: 1000 bytes to the kilobyte on a Mac. */
const formatDisk = (data: ProcessUsage, bytes: number) => legacy().UsageChart.formatDisk(bytes, data.platform);

function agoText(at: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

type RingOptions = {
  label: string;
  total: number;
  format: (bytes: number) => string;
  center: { big: string; small: string };
  details?: (slice: AnySlice) => React.ReactElement[] | null;
};

/** The attributes of a legend row, as the legacy markup has them, in its order. */
function legendAttrs(slice: AnySlice, id: string, sub: boolean, open: boolean): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (slice.owner) attrs['data-owner'] = ownerKey(slice.owner);
  if (slice.owner) attrs.title = 'Show it in the list';
  if (sub) {
    attrs['data-expand'] = id;
    attrs['aria-expanded'] = String(open);
    attrs.title = `${open ? 'Hide' : 'Show'} its folders`;
  }
  return attrs;
}

type LegendContext = Readonly<{
  ring: 'mem' | 'disk';
  snap: Snapshot;
  opts: RingOptions;
  painter: ReturnType<typeof usePainter>;
  state: (key: string) => string;
  share: (bytes: number) => string;
  shown: (slice: AnySlice) => number;
}>;

/** A slice's row, followed by its folders when they are open. */
function legendRow(slice: AnySlice, { ring, snap, opts, painter, state, share, shown }: LegendContext): React.ReactElement {
  const sub = opts.details ? opts.details(slice) : null;
  const id = `${ring}:${slice.key}`;
  const open = !!sub && snap.openLegend.has(id);
  const shared = slice.display != null && slice.display > slice.bytes;
  return (
    <React.Fragment key={slice.key}>
      <li className={`pm-legend-row${state(slice.key)}${slice.owner || sub ? ' pm-legend-owner' : ''}`} tabIndex={0} data-slice={id} {...legendAttrs(slice, id, !!sub, open)}>
        <span className="pm-dot" style={painter.style({ background: slice.color })}></span>
        <span className="pm-legend-name">
          {sub ? <span className={`pm-legend-chevron${open ? ' open' : ''}`} dangerouslySetInnerHTML={{ __html: CHEVRON }}></span> : null}
          {slice.label}
          {shared ? (
            <span className="pm-legend-tag" title="Part of it is also in another project, where the ring counts it">
              shared
            </span>
          ) : null}
        </span>
        <span className="pm-legend-value">{opts.format(shown(slice))}</span>
        <span className="pm-legend-share">{share(shown(slice))}</span>
      </li>
      {open ? sub : null}
    </React.Fragment>
  );
}

/** A ring and its legend; pointing at a slice or a row lights both and shows it in the middle. */
function Ring({ ring, slices, snap, opts }: Readonly<{ ring: 'mem' | 'disk'; slices: AnySlice[]; snap: Snapshot; opts: RingOptions }>) {
  const painter = usePainter();
  const UsageChart = legacy().UsageChart;
  const active = snap.activeSlice?.startsWith(`${ring}:`) ? snap.activeSlice.slice(ring.length + 1) : null;
  const byKey = new Map(slices.map((slice) => [slice.key, slice]));
  // With a slice or a row pointed at, the others are dimmed.
  const others = active ? ' is-dim' : '';
  const state = (key: string) => (active === key ? ' is-active' : others);
  const ownerAttr = (slice: AnySlice) => (slice.owner ? { 'data-owner': ownerKey(slice.owner) } : {});
  const share = (bytes: number) => UsageChart.formatPercent(bytes, opts.total);
  const shown = (slice: AnySlice) => slice.display ?? slice.bytes;
  const paths = UsageChart.donutPaths(slices, { size: 120, thickness: 14 }).map(({ key, d }) => {
    const slice = present(byKey.get(key), 'slice');
    return <path key={key} className={`pm-slice${state(key)}`} d={d} fill={painter.color(slice.color, 'fill')} data-slice={`${ring}:${key}`} {...ownerAttr(slice)}></path>;
  });
  const pointed = active ? byKey.get(active) : null;
  const middle = pointed ? (
    <>
      <span className="pm-ring-big">{opts.format(shown(pointed))}</span>
      <span className="pm-ring-small">{`${pointed.label} · ${share(shown(pointed))}`}</span>
    </>
  ) : (
    <>
      <span className="pm-ring-big">{opts.center.big}</span>
      <span className="pm-ring-small">{opts.center.small}</span>
    </>
  );
  const legend = slices.map((slice) => legendRow(slice, { ring, snap, opts, painter, state, share, shown }));
  return (
    <div className="pm-ring-wrap">
      <div className="pm-ring" role="img" aria-label={opts.label}>
        <svg viewBox="0 0 120 120" width="120" height="120" aria-hidden="true">
          {paths}
        </svg>
        <div className="pm-ring-center">{middle}</div>
      </div>
      <ul className="pm-legend">{legend}</ul>
    </div>
  );
}

function MeasureLine({ snap }: Readonly<{ snap: Snapshot }>) {
  const projectDisk = snap.projectDisk;
  if (!projectDisk) return null;
  if (projectDisk.measuring) {
    return <>{projectDisk.projects ? 'Measuring the projects again…' : 'Measuring the projects (their folder and attached folders)…'}</>;
  }
  if (!projectDisk.measuredAt) return null;
  return (
    <>
      {`Projects measured ${agoText(projectDisk.measuredAt)} · `}
      <button type="button" className="pm-link" data-disk-action="measure">
        Measure again
      </button>
    </>
  );
}

type CardProps = Readonly<{
  snap: Snapshot;
  data: ProcessUsage;
  /** The button at its top right. */
  action?: React.ReactNode;
}>;

/** What the line under the first disk adds when little is free on it. */
function lowSpaceNote(level: NonNullable<Snapshot['disk']>['level']): React.ReactElement | null {
  if (level === 'high')
    return (
      <>
        {' · '}
        <span className="pm-low pm-low-high">Almost full</span>
      </>
    );
  return level === 'mid' ? (
    <>
      {' · '}
      <span className="pm-low">Low on space</span>
    </>
  ) : null;
}

/** The disks after the first one, each a bar. */
function otherDisks(others: NonNullable<ProcessUsage['disks']>, fmt: (bytes: number) => string): React.ReactElement[] {
  const UsageChart = legacy().UsageChart;
  return others.map((disk, i) => {
    const { used: share, level: tone } = UsageChart.diskLevel(disk);
    return (
      <div key={i} className="pm-disk" title={disk.mount}>
        <div className="pm-disk-top">
          <span className="pm-disk-name">{disk.name}</span>
          <span className="pm-disk-free">{`${fmt(disk.freeBytes)} free of ${fmt(disk.totalBytes)}`}</span>
        </div>
        <div className="pm-meter">
          <span className={`pm-level-${tone}`} style={{ width: `${(share * 100).toFixed(2)}%` }}></span>
        </div>
      </div>
    );
  });
}

export function DiskCard({ snap, data, action }: CardProps) {
  const disks = data.disks || [];
  if (!disks.length || !snap.disk) return null;
  const UsageChart = legacy().UsageChart;
  const main = present(disks[0], 'disk');
  const others = disks.slice(1);
  const fmt = (bytes: number) => formatDisk(data, bytes);
  const used = Math.max(0, (main.totalBytes || 0) - (main.freeBytes || 0));
  const count = disks.length > 1 ? ` · ${disks.length} disks` : '';
  const label = `${main.name}: ${fmt(used)} used of ${fmt(main.totalBytes)}, ${fmt(main.freeBytes)} free`;
  return (
    <div className="pm-card pm-card-disks">
      {action}
      <div className="pm-card-label">{`Disk${count}`}</div>
      <div className="pm-card-value">
        {fmt(used)} <span className="pm-card-unit">{`/ ${fmt(main.totalBytes)}`}</span>
      </div>
      <div className="pm-card-key">used / size</div>
      <Ring
        ring="disk"
        slices={snap.disk.slices}
        snap={snap}
        opts={{
          label,
          total: main.totalBytes,
          format: fmt,
          center: { big: UsageChart.formatPercent(used, main.totalBytes) || '—', small: 'used' },
          details: diskDetails(data, snap, (bytes) => formatDisk(data, bytes)),
        }}
      />
      <div className="pm-card-hint" title={main.mount}>
        {`${fmt(main.freeBytes)} free on ${main.name}`}
        {lowSpaceNote(snap.disk.level)}
      </div>
      <div className="pm-card-hint">
        <MeasureLine snap={snap} />
      </div>
      {otherDisks(others, fmt)}
    </div>
  );
}

type MemoryTotals = ReturnType<typeof UsageChartModule.memoryTotals>;

/** Under the memory's ring: what the app uses, then its sessions and tasks, the processes, what is free. */
function memoryHint(totals: MemoryTotals): string {
  const formatBytes = legacy().UsageChart.formatBytes;
  const running = [`${totals.sessions} session${totals.sessions === 1 ? '' : 's'}`];
  if (totals.tasks) running.push(`${totals.tasks} task${totals.tasks === 1 ? '' : 's'}`);
  const hint = [`app ${formatBytes(totals.appBytes)}`, `${running.join(', ')} ${formatBytes(totals.ownersBytes)}`, `${totals.processes} process${totals.processes === 1 ? '' : 'es'}`];
  if (totals.free !== null) hint.push(`${formatBytes(totals.free)} free`);
  return hint.join(' · ');
}

/** The memory's ring: its name and what is in its middle, the computer's use when that is known, else Axiboard's. */
function memoryRing(totals: MemoryTotals): { label: string; center: RingOptions['center'] } {
  const UsageChart = legacy().UsageChart;
  const formatBytes = UsageChart.formatBytes;
  if (totals.used === null) {
    return {
      label: `Axiboard and its sessions use ${formatBytes(totals.ours)} of ${formatBytes(totals.installed)} installed`,
      center: { big: UsageChart.formatPercent(totals.ours, totals.installed) || '—', small: 'Axiboard' },
    };
  }
  return {
    label: `Axiboard and its sessions use ${formatBytes(totals.ours)}; ${formatBytes(totals.used)} of ${formatBytes(totals.installed)} is in use on this computer`,
    center: { big: UsageChart.formatPercent(totals.used, totals.installed) || '—', small: 'in use' },
  };
}

export function MemoryCard({ snap, data, action }: CardProps): React.ReactElement {
  const UsageChart = legacy().UsageChart;
  const formatBytes = UsageChart.formatBytes;
  const totals = UsageChart.memoryTotals(data);
  const hint = memoryHint(totals);
  const { label, center } = memoryRing(totals);
  return (
    <div className="pm-card pm-card-mem">
      {action}
      <div className="pm-card-label">Memory</div>
      <div className="pm-card-value">
        <span className="pm-v-ours">{formatBytes(totals.ours)}</span>
        {totals.used === null ? null : (
          <>
            {' '}
            <span className="pm-v-used">{`/ ${formatBytes(totals.used)}`}</span>
          </>
        )}{' '}
        <span className="pm-card-unit">{`/ ${formatBytes(totals.installed)}`}</span>
      </div>
      <div className="pm-card-key">{`Axiboard and its sessions${totals.used === null ? '' : ' / in use'} / installed`}</div>
      <Ring ring="mem" slices={snap.mem?.slices || []} snap={snap} opts={{ label, total: totals.installed, format: formatBytes, center }} />
      <div className="pm-card-hint">{hint}</div>
    </div>
  );
}
