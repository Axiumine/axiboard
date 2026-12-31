// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The SVG geometry of a ring of slices, as the Task Manager's rings are drawn (part of usage-chart.ts). No DOM,
// no Node.

const round = (n: number): number => Math.round(n * 100) / 100;

function point(cx: number, cy: number, r: number, angle: number): [number, number] {
  return [round(cx + r * Math.sin(angle)), round(cy - r * Math.cos(angle))];
}

type Ring = { cx: number; cy: number; outer: number; inner: number };

function sector(ring: Ring, start: number, end: number): string {
  const { cx, cy, outer, inner } = ring;
  const large = end - start > Math.PI ? 1 : 0;
  const [x0, y0] = point(cx, cy, outer, start);
  const [x1, y1] = point(cx, cy, outer, end);
  const [x2, y2] = point(cx, cy, inner, end);
  const [x3, y3] = point(cx, cy, inner, start);
  return `M${x0} ${y0}A${outer} ${outer} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${inner} ${inner} 0 ${large} 0 ${x3} ${y3}Z`;
}

type Arc = { key: string; sweep: number };

/** The arcs with none thinner than `least`: what the thin ones gain is taken from the others, when they have it. */
function widened(arcs: Arc[], least: number): Arc[] {
  const extra = arcs.reduce((sum, { sweep: w }) => sum + (w < least ? least - w : 0), 0);
  const large = arcs.reduce((sum, { sweep: w }) => sum + (w < least ? 0 : w), 0);
  if (extra > 0 && large > extra) return arcs.map(({ key, sweep: w }) => ({ key, sweep: w < least ? least : w - extra * (w / large) }));
  return arcs;
}

/** The path of an arc of the ring: two halves for the whole of it, as one arc cannot close a circle. */
function arcPath(ring: Ring, start: number, end: number): string {
  if (end - start >= Math.PI * 2 - 0.0001) {
    const mid = start + Math.PI;
    return sector(ring, start, mid) + sector(ring, mid, end - 0.0001);
  }
  return sector(ring, start, end);
}

/**
 * SVG paths for a ring of slices, clockwise from the top, with a small gap
 * between slices. Slices of 0 get no path; a small one still gets a sliver
 * (`minAngle`, taken from the large ones) so that it can be seen and pointed
 * at; a slice that is the whole ring is drawn as two halves (one arc cannot
 * close a circle). Resolves [{ key, d }].
 */
function donutPaths(slices: { key: string; bytes: number }[], { size = 120, thickness = 14, gap = 2, minAngle = 0.05 }: { size?: number; thickness?: number; gap?: number; minAngle?: number } = {}): { key: string; d: string }[] {
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.bytes || 0), 0);
  if (!total) return [];
  const outer = size / 2;
  const inner = Math.max(0, outer - thickness);
  const c = size / 2;
  const ring: Ring = { cx: c, cy: c, outer, inner };
  const visible = slices.filter((slice) => slice.bytes > 0);
  const pad = visible.length > 1 ? gap / outer / 2 : 0;
  const arcs = widened(
    visible.map((slice) => ({ key: slice.key, sweep: (slice.bytes / total) * Math.PI * 2 })),
    minAngle + 2 * pad,
  );
  const paths: { key: string; d: string }[] = [];
  let angle = 0;
  for (const { key, sweep } of arcs) {
    const start = angle + pad;
    const end = angle + sweep - pad;
    angle += sweep;
    if (end - start <= 0.002) continue;
    paths.push({ key, d: arcPath(ring, start, end) });
  }
  return paths;
}

export { donutPaths };
