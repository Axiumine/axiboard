// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What codex-rs/tui/src/slash_command.rs says of the slash commands: a part of codex.ts's parser (the parser hash of
// a CLI takes its `<cli>-*` modules in).

import { closingBrace } from './markdown';
import { present } from '../../../common/present';

/** A variant of `enum SlashCommand`: its name as typed and its aliases. */
interface SlashVariant {
  variant: string;
  name: string;
  aliases: string[];
}

const kebab = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();

/** The body of a Rust item from its opening brace, braces balanced (strings skipped). */
function block(source: string, from: number): string {
  const open = source.indexOf('{', from);
  if (open < 0) return '';
  const close = closingBrace(source, open, '"');
  return close < 0 ? '' : source.slice(open + 1, close);
}

function fnBody(source: string, name: string): string {
  const found = [...source.matchAll(/fn\s+(\w+)\s*\(/g)].find((m) => m[1] === name);
  return found ? block(source, found.index) : '';
}

const variantsIn = (text: string): string[] => [...text.matchAll(/SlashCommand::(\w+)/g)].map((m) => present(m[1], 'the name of a variant'));

/** An arm of a `match self`: the variants joined by "|", and what its right side says. */
interface Arm {
  variants: string[];
  found: RegExpExecArray;
}

/** The arms whose right side `tail` (sticky) reads, from its "=>" on. Each variant is looked at once. */
function armsOf(body: string, tail: RegExp): Arm[] {
  const out: Arm[] = [];
  const joined = /\s*\|\s*(?=SlashCommand::\w)/y;
  let variants: string[] = [];
  let read = 0;
  for (const m of body.matchAll(/SlashCommand::(?=(\w+))/g)) {
    if (m.index < read) continue;
    const variant = present(m[1], 'the name of a variant');
    const end = m.index + m[0].length + variant.length;
    variants.push(variant);
    joined.lastIndex = end;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- sticky: read from one place only, and its spaces cannot match the bar between them
    if (joined.test(body)) continue;
    tail.lastIndex = end;
    const found = tail.exec(body);
    if (found) {
      out.push({ variants, found });
      read = tail.lastIndex;
    }
    variants = [];
  }
  return out;
}

/**
 * The variants of `enum SlashCommand`, in order, each with the name typed
 * (strum: `to_string`, else the first `serialize`, else kebab-case) and its
 * aliases (the other `serialize` values).
 */
function parseEnum(source: string): SlashVariant[] {
  const at = source.search(/pub\s+enum\s+SlashCommand\b/);
  if (at < 0) return [];
  const body = block(source, at).replace(/\/\/[^\n]*/g, '');
  const out: SlashVariant[] = [];
  let attrs: string[] = [];
  const re = /#\[strum\(([^)]*)\)]|\b([A-Z]\w*)\s*,/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (m[1] !== undefined) {
      attrs.push(m[1]);
      continue;
    }
    const variant = present(m[2], 'the variant of the enum');
    const text = attrs.join(',');
    const toString = /to_string\s*=\s*"([^"]+)"/.exec(text);
    const serialize = [...text.matchAll(/serialize\s*=\s*"([^"]+)"/g)].map((s) => present(s[1], 'a serialize value'));
    const name = toString ? present(toString[1], 'the to_string value') : serialize[0] || kebab(variant);
    out.push({ variant, name, aliases: serialize.filter((s) => s !== name) });
    attrs = [];
  }
  return out;
}

/** `match self { A | B => "text", C => { "text" } }` as variant → text. */
function parseDescriptions(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { variants, found } of armsOf(fnBody(source, 'description'), /\s*=>\s*(?:\{\s*"|")((?:[^"\\]|\\.)*)"/y)) for (const v of variants) out[v] = present(found[1], 'the text of an arm').replace(/\\"/g, '"');
  return out;
}

/** The variants a `matches!(self, …)` function lists. */
function matchesSet(source: string, name: string): Set<string> {
  return new Set(variantsIn(fnBody(source, name)));
}

/** The arms of a `match self { … => true/false }` function, as variant → boolean. */
function boolArms(source: string, name: string): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const { variants, found } of armsOf(fnBody(source, name), /\s*=>\s*(true|false)/y)) for (const v of variants) out[v] = found[1] === 'true';
  return out;
}

/** The variants `is_visible` shows only in debug builds. */
function debugOnly(source: string): Set<string> {
  return new Set(armsOf(fnBody(source, 'is_visible'), /\s*=>\s*cfg!\(debug_assertions\)/y).flatMap((arm) => arm.variants));
}

export { parseEnum, parseDescriptions, matchesSet, boolArms, debugOnly };
export type { SlashVariant };
