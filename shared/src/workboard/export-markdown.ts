// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// export-markdown.ts — a board as an outline in Markdown: its frames as headings, what each holds in the order one reads it, and
// then what the connectors join.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { toMarkdown } from './markdown-out';
import { byOrder } from './order';
import { isEmpty, oneLine, plainText } from './rich';
import type { BoardElement, Box, End } from './types';
import { readWidget } from './widgets/registry';

const ROW = 24;
const reading = (a: BoardElement, b: BoardElement): number => Math.round(a.box[1] / ROW) - Math.round(b.box[1] / ROW) || a.box[0] - b.box[0] || byOrder(a, b);

function textOf(element: BoardElement): string {
  switch (element.kind) {
    case 'sticky':
    case 'text':
    case 'shape':
      return element.props.text && !isEmpty(element.props.text) ? toMarkdown(element.props.text) : '';
    case 'image':
      return `![${element.alt ?? ''}](<${element.props.path}>)`;
    case 'widget': {
      const known = readWidget(element.props);
      return known ? known.def.markdown(known.data) : '';
    }
    default:
      return '';
  }
}

function nameOf(end: End, byId: ReadonlyMap<string, BoardElement>): string {
  const element = 'el' in end ? byId.get(end.el) : undefined;
  if (!element) return '(a point)';
  if (element.kind === 'sticky' || element.kind === 'text' || element.kind === 'shape') return oneLine(element.props.text ? plainText(element.props.text) : '', 60) || element.kind;
  return element.kind === 'frame' ? element.props.title : oneLine(textOf(element), 60) || element.kind;
}

function connections(elements: readonly BoardElement[], byId: ReadonlyMap<string, BoardElement>): string {
  const lines = elements.flatMap((element) => {
    if (element.kind !== 'connector') return [];
    const { from, to, label } = element.props;
    const said = label?.text ? `: ${label.text}` : '';
    return [`- ${nameOf(from, byId)} → ${nameOf(to, byId)}${said}`];
  });
  return lines.length > 0 ? `## Connections\n\n${lines.join('\n')}` : '';
}

const framePlace = (frame: BoardElement & { kind: 'frame' }): readonly [number, Box] => [frame.props.order ?? Number.MAX_SAFE_INTEGER, frame.box];

function boardMarkdown(name: string, elements: readonly BoardElement[]): string {
  const shown = elements.filter(({ hidden }) => !hidden);
  const byId = new Map(shown.map((element) => [element.id, element]));
  const frames = shown.filter((element) => element.kind === 'frame').sort((a, b) => framePlace(a)[0] - framePlace(b)[0] || reading(a, b));
  const inFrame = new Set(frames.map(({ id }) => id));
  const section = (frame: string | undefined): string[] =>
    shown
      .filter((element) => element.kind !== 'frame' && (frame === undefined ? element.frame === undefined || !inFrame.has(element.frame) : element.frame === frame))
      .sort(reading)
      .map(textOf)
      .filter(Boolean);
  const parts = [`# ${name}`, ...section(undefined), ...frames.flatMap((frame) => [`## ${frame.props.title || 'Frame'}`, ...section(frame.id)]), connections(shown, byId)];
  return `${parts.filter(Boolean).join('\n\n')}\n`;
}

export { boardMarkdown };
