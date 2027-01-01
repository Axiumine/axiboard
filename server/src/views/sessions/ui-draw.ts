// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The components of a shown interface that tell something, drawn with text. What has no form in a terminal says so: a
// picture from the web, a line or radar chart (its figures stand for it), the editing of a table's cells.
import type { ElementNode } from '@openuidev/lang-core';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Tone } from '../../ui/tone';
import { add, deeper, list, nodes, str, textOf, type Drawer, type Drawing } from './ui-types';

const MOST_CELL = 30;
const BAR = 20;

/** Rows under their header, each column as wide as its widest cell, up to a limit. */
function table(draw: Drawing, header: readonly string[], body: readonly (readonly string[])[]): void {
  const cell = (row: readonly string[], at: number): string => row[at] ?? '';
  const widths = header.map((name, at) => Math.min(MOST_CELL, Math.max(name.length, ...body.map((row) => cell(row, at).length))));
  const line = (row: readonly string[]): string =>
    widths
      .map((width, at) => cell(row, at).slice(0, width).padEnd(width))
      .join('  ')
      .trimEnd();
  add(draw, line(header), { tone: 'accent' });
  for (const row of body) add(draw, line(row));
}

const titled =
  (title: string, under: string): Drawer =>
  (node, draw) => {
    const head = str(node.props[title]);
    const sub = str(node.props[under]);
    if (head) add(draw, head, { tone: 'accent' });
    if (sub) add(draw, sub, { tone: 'muted' });
  };

const markdown =
  (name: string): Drawer =>
  (node, draw) =>
    add(draw, str(node.props[name]), { markdown: true });

/** A figure with its words, and what it was before. */
const figure: Drawer = ({ props }, draw) => {
  const was = str(props['previousValue']);
  const parts = [str(props['value']), was && `(was ${was})`, str(props['subtext']), str(fieldsOf(props['trend'])['value']) || str(props['trend'])];
  add(draw, parts.filter(Boolean).join(' '));
};

const TONES: Readonly<Record<string, Tone>> = { info: 'info', warning: 'warning', error: 'danger', danger: 'danger', success: 'ok' };

const callout: Drawer = ({ props }, draw) => {
  if (props['visible'] === false) return;
  const variant = str(props['variant']) || 'neutral';
  const words = [str(props['title']), str(props['description'])].filter(Boolean).join(': ');
  add(draw, `▌ ${variant}: ${words}`, { tone: TONES[variant] ?? 'muted' });
};

const code: Drawer = ({ props }, draw) => {
  add(draw, str(props['language']) || 'code', { tone: 'muted' });
  for (const line of str(props['codeString']).split('\n')) add(deeper(draw), line);
};

/** A picture the source holds is drawn; one of an address is named, as nothing here reads the web. */
function picture(draw: Drawing, src: string, alt: string): void {
  if (src.startsWith('data:image/')) add(draw, alt, { picture: src });
  else {
    const address = src ? ` (${src}) · a terminal draws no picture from the web` : '';
    add(draw, `Picture: ${alt}${address}`, { tone: 'muted' });
  }
}

const image: Drawer = ({ props }, draw) => picture(draw, str(props['src']), str(props['alt']));

const gallery: Drawer = ({ props }, draw) => {
  for (const one of list(props['images']).map(fieldsOf)) picture(draw, str(one['src']), str(one['alt']) || str(one['details']));
};

const imageText: Drawer = (node, draw) => {
  image(node, draw);
  titled('title', 'subtitle')(node, draw);
};

const columns: Drawer = ({ props }, draw) => {
  const cols = nodes(props['columns']);
  const data = cols.map((col) => list(col.props['data']));
  const rows = Math.max(0, ...data.map((one) => one.length));
  table(
    draw,
    cols.map((col) => str(col.props['label'])),
    Array.from({ length: rows }, (_, at) => data.map((one) => textOf(one[at]))),
  );
};

const editable: Drawer = ({ props }, draw) => {
  const header = list(props['columns']).map((column) => str(fieldsOf(column)['header']) || str(fieldsOf(column)['key']));
  table(
    draw,
    header,
    list(props['data']).map((row) => list(fieldsOf(row)['values']).map(textOf)),
  );
  add(draw, 'Its cells cannot be edited in a terminal.', { tone: 'muted' });
};

const entities: Drawer = ({ props }, draw) => {
  const pair = (entry: unknown): string => [str(fieldsOf(entry)['left']), str(fieldsOf(entry)['right'])].join('  ');
  if (props['header']) add(draw, pair(props['header']), { tone: 'accent' });
  for (const row of list(props['rows'])) add(draw, pair(row));
  if (props['footer']) add(draw, pair(props['footer']), { tone: 'accent' });
};

const steps: Drawer = ({ props }, draw) => {
  for (const [at, step] of nodes(props['items']).entries()) {
    add(draw, `${at + 1}. ${str(step.props['title'])}`, { tone: 'accent' });
    add(deeper(draw), str(step.props['details']), { markdown: true });
  }
};

const listItems: Drawer = ({ props }, draw) => {
  for (const [at, item] of nodes(props['items']).entries()) {
    const title = str(item.props['title']);
    add(draw, `${at + 1}. ${[title, str(item.props['subtitle'])].filter(Boolean).join(' — ')}`);
    const action = item.props['action'];
    if (!action) continue;
    const label = str(item.props['actionLabel']) || title;
    add(deeper(draw), `[ ${label} ]`, { tone: 'accent', control: { kind: 'button', label, action, form: draw.form, primary: false } });
  }
};

const tags: Drawer = ({ props }, draw) =>
  add(
    draw,
    list(props['tags'])
      .map((tag) => `[${textOf(tag)}]`)
      .join(' '),
  );

const bar = (value: number, most: number): string => '█'.repeat(Math.round((Math.abs(value) / (most || 1)) * BAR));

const numberOf = (value: unknown): number => (typeof value === 'number' ? value : 0);

/** A bar for each figure of each series. */
const bars: Drawer = ({ props }, draw) => {
  const labels = list(props['labels']).map(str);
  const series = nodes(props['series']);
  const most = Math.max(0, ...series.flatMap((one) => list(one.props['values']).map((value) => Math.abs(numberOf(value)))));
  const width = Math.max(0, ...labels.map((label) => label.length));
  for (const one of series) {
    add(draw, str(one.props['category']), { tone: 'accent' });
    const values = list(one.props['values']);
    for (const [at, label] of labels.entries()) add(draw, `${label.padEnd(width)} ${bar(numberOf(values[at]), most)} ${str(values[at]) || '-'}`);
  }
};

/** Lines, areas and a radar: their figures in a table. */
const figures: Drawer = ({ typeName, props }, draw) => {
  const series = nodes(props['series']);
  add(draw, `${typeName.replace('Chart', '')} chart, as its figures:`, { tone: 'muted' });
  table(
    draw,
    ['', ...series.map((one) => str(one.props['category']))],
    list(props['labels']).map((label, at) => [str(label), ...series.map((one) => str(list(one.props['values'])[at]) || '-')]),
  );
};

/** The parts of a whole, each with its share. */
const shares: Drawer = ({ props }, draw) => {
  const labels = list(props['labels']).map(str);
  const values = list(props['values']).map(numberOf);
  // Shares are of the sizes: a figure below zero would make a bar of less than nothing.
  const total = values.reduce((sum, value) => sum + Math.abs(value), 0);
  const width = Math.max(0, ...labels.map((label) => label.length));
  for (const [at, label] of labels.entries()) {
    const value = numberOf(values[at]);
    add(draw, `${label.padEnd(width)} ${bar(value, total)} ${value} (${Math.round((Math.abs(value) / (total || 1)) * 100)}%)`);
  }
};

const scatter: Drawer = ({ props }, draw) => {
  add(draw, 'Scatter chart, as its points:', { tone: 'muted' });
  for (const one of nodes(props['datasets'])) {
    const points = nodes(one.props['points']).map((point) => `(${str(point.props['x'])}, ${str(point.props['y'])})`);
    add(draw, `${str(one.props['name'])}: ${points.join(' ')}`);
  }
};

/** What holds others and says nothing of its own: these of its arguments are how it looks. */
const LOOKS: ReadonlySet<string> = new Set(['id', 'variant', 'direction', 'gap', 'align', 'justify', 'wrap', 'size', 'layout', 'responsive', 'bgColor', 'bgImageSrc', 'bgImageAlt', 'icon', 'action', 'binding']);

export function container({ typeName, props }: ElementNode, draw: Drawing): void {
  for (const [name, value] of Object.entries(props)) {
    if (!LOOKS.has(name)) draw.walk(value, draw);
  }
  if (typeName.endsWith('CardBlock') && props['action']) add(draw, 'Choosing a card has no form in a terminal: answer in the message box.', { tone: 'muted' });
}

export const TELLING_DRAWERS: ReadonlyMap<string, Drawer> = new Map<string, Drawer>([
  ['CardHeader', titled('title', 'subtitle')],
  ['InlineHeader', titled('heading', 'description')],
  ['IconText', titled('title', 'subtitle')],
  ['TextContent', markdown('text')],
  ['MarkDownRenderer', markdown('textMarkdown')],
  ['Label', markdown('text')],
  ['Text', figure],
  ['BoldText', figure],
  ['MetricIndicatorInline', figure],
  ['MetricIndicatorWithStrikethrough', figure],
  ['Callout', callout],
  ['TextCallout', callout],
  ['CodeBlock', code],
  ['Image', image],
  ['ImageBlock', image],
  ['ImageGallery', gallery],
  ['ImageText', imageText],
  ['ImageTextLarge', imageText],
  ['Separator', (_node, draw) => add(draw, '────────', { tone: 'muted' })],
  ['Table', columns],
  ['EditableTable', editable],
  ['EntityList', entities],
  ['Steps', steps],
  ['ListBlock', listItems],
  ['Tag', (node, draw) => add(draw, `[${textOf(node)}]`)],
  ['TagBlock', tags],
  ['BarChart', bars],
  ['HorizontalBarChart', bars],
  ['LineChart', figures],
  ['AreaChart', figures],
  ['RadarChart', figures],
  ['PieChart', shares],
  ['RadialChart', shares],
  ['SingleStackedBarChart', shares],
  ['ScatterChart', scatter],
  ['Slice', (node, draw) => add(draw, `${str(node.props['category'])}: ${str(node.props['value'])}`)],
  ['Icon', () => undefined],
]);
