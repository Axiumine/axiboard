// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// convert.ts — a text of the board as the editor's document and back. The editor has one kind of paragraph, which carries
// what it is (schema.ts), and a mark for each look.
import type { JSONContent } from '@tiptap/core';
import { tidy } from '../../../../../../shared/src/workboard/rich';
import type { Marks, Paragraph, Rich, Run } from '../../../../../../shared/src/workboard/types';

const NAMES = { b: 'bold', i: 'italic', u: 'underline', s: 'strike', code: 'code' } as const;
const FLAGS = ['b', 'i', 'u', 's', 'code'] as const;

type Mark = NonNullable<JSONContent['marks']>[number];

function marksOf(marks: Marks): Mark[] {
  const out: Mark[] = FLAGS.filter((flag) => marks[flag]).map((flag) => ({ type: NAMES[flag] }));
  if (marks.link) out.push({ type: 'link', attrs: { href: marks.link } });
  if (marks.color || marks.size) out.push({ type: 'textStyle', attrs: { color: marks.color ?? null, fontSize: marks.size ? `${marks.size}px` : null } });
  if (marks.hl) out.push({ type: 'highlight', attrs: { color: marks.hl } });
  return out;
}

const textOf = ([text, marks = {}]: Run): JSONContent => ({ type: 'text', text, marks: marksOf(marks) });

export function toDoc(rich: Rich): JSONContent {
  return {
    type: 'doc',
    content: tidy(rich).p.map(({ kind, level = 0, align, done, r }) => ({ type: 'paragraph', attrs: { kind, level, align: align ?? null, done: done === true }, content: r.map(textOf) })),
  };
}

const VALUED: Readonly<Record<string, (attrs: Record<string, unknown>) => Marks>> = {
  link: ({ href }) => (typeof href === 'string' ? { link: href } : {}),
  highlight: ({ color }) => (typeof color === 'string' ? { hl: color } : {}),
  textStyle: ({ color, fontSize }) => ({ ...(typeof color === 'string' && { color }), ...(typeof fontSize === 'string' && { size: Number.parseFloat(fontSize) }) }),
};

function lookOf({ type, attrs = {} }: Mark): Marks {
  const flag = FLAGS.find((name) => NAMES[name] === type);
  return flag ? { [flag]: true } : (VALUED[type]?.(attrs) ?? {});
}

const runOf = ({ text = '', marks = [] }: JSONContent): Run => [text, Object.assign({}, ...marks.map(lookOf)) as Marks];

function paragraphOf({ attrs = {}, content = [] }: JSONContent): Paragraph {
  const { kind, level, align, done } = attrs as { kind: Paragraph['kind']; level: number; align: Paragraph['align'] | null; done: boolean };
  return { kind, level, ...(align && { align }), ...(done && { done: true }), r: content.map(runOf) };
}

export const fromDoc = (doc: JSONContent): Rich => tidy({ p: (doc.content ?? []).map(paragraphOf) });
