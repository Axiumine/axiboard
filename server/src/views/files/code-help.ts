// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a language server says of a symbol (hover) and of a call being written (signature help), as the desktop's tooltips
// show it.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { documentationOf } from './code-completion';

/** One part of a hover: a string of Markdown, { kind, value }, or { language, value } for a piece of code. */
function part(value: unknown): string {
  if (typeof value === 'string') return value;
  const { language, value: text } = isRecord(value) ? value : {};
  if (typeof text !== 'string') return '';
  return typeof language === 'string' ? ['```' + language, text, '```'].join('\n') : text;
}

/** A hover's answer as Markdown; '' when it says nothing. */
export function hoverOf(answer: unknown): string {
  const contents = isRecord(answer) ? answer['contents'] : undefined;
  const parts: readonly unknown[] = isList(contents) ? contents : [contents];
  return parts.map(part).filter(Boolean).join('\n\n').trim();
}

/** The signature in front, with the part of its label that is the parameter being written. */
export interface Signature {
  readonly label: string;
  readonly from: number;
  readonly to: number;
  readonly doc: string;
  /** Which one of how many, from 1. */
  readonly index: number;
  readonly count: number;
}

/** Where a parameter stands in the label: it is given as [from, to) or as its words. */
function rangeOf(parameter: unknown, label: string): { from: number; to: number } {
  const own = isRecord(parameter) ? parameter['label'] : undefined;
  if (isList(own)) return { from: Number(own[0]), to: Number(own[1]) };
  const at = typeof own === 'string' ? label.indexOf(own) : -1;
  return typeof own === 'string' && at >= 0 ? { from: at, to: at + own.length } : { from: 0, to: 0 };
}

const within = (at: number, count: number): number => Math.max(0, Math.min(at, count - 1));

/** A textDocument/signatureHelp answer; null when there is none. `chosen` is the signature the person is on. */
export function signatureOf(answer: unknown, chosen: number | null): Signature | null {
  const { signatures, activeSignature, activeParameter } = isRecord(answer) ? answer : {};
  const all: readonly unknown[] = isList(signatures) ? signatures : [];
  const at = within(chosen ?? (Number(activeSignature) || 0), all.length);
  const one = all[at];
  if (!isRecord(one) || typeof one['label'] !== 'string') return null;
  const parameters: readonly unknown[] = isList(one['parameters']) ? one['parameters'] : [];
  const active = Number(one['activeParameter'] ?? activeParameter) || 0;
  return { label: one['label'], ...rangeOf(parameters[active], one['label']), doc: documentationOf(one['documentation']), index: at + 1, count: all.length };
}
