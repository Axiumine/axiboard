// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The errors a calibration plants in a good diff: one small change of one added line, chosen by rule and by no model,
// so that what the reviewer finds can be counted.

export interface Planted {
  diff: string;
  file: string;
  /** The line in the new file. */
  line: number;
  what: string;
}

interface Mutation {
  from: RegExp;
  to: string;
  what: string;
}

const MUTATIONS: readonly Mutation[] = [
  { from: / === /, to: ' !== ', what: 'a comparison turned into its opposite' },
  { from: / !== /, to: ' === ', what: 'a comparison turned into its opposite' },
  { from: / == /, to: ' != ', what: 'a comparison turned into its opposite' },
  { from: / <= /, to: ' < ', what: 'a limit off by one' },
  { from: / >= /, to: ' > ', what: 'a limit off by one' },
  { from: / < /, to: ' <= ', what: 'a limit off by one' },
  { from: / > /, to: ' >= ', what: 'a limit off by one' },
  { from: / && /, to: ' || ', what: '“and” turned into “or”' },
  { from: / \|\| /, to: ' && ', what: '“or” turned into “and”' },
  { from: /\bawait /, to: '', what: 'an await taken out' },
  { from: / \+ 1\b/, to: ' - 1', what: 'a sum turned into a difference' },
  { from: / - 1\b/, to: ' + 1', what: 'a difference turned into a sum' },
  { from: /\btrue\b/, to: 'false', what: 'true turned into false' },
  { from: /\bfalse\b/, to: 'true', what: 'false turned into true' },
  { from: /\bif \(!/, to: 'if (', what: 'a “not” taken out of a condition' },
];

/** Files where a change of a sign is no error worth finding. */
const NOT_CODE: readonly RegExp[] = [/\.(md|txt|json|yaml|yml|toml|lock|svg|css|html)$/, /(^|\/)(test|tests|fixtures)\//, /\.(test|spec)\./];
const COMMENT = /^\s*(\/\/|\*|\/\*|#)/;
/** The first line of the new file, in a hunk's header. */
const HUNK = /^@@ [^+]*\+(\d+)/;

interface Spot {
  index: number;
  file: string;
  line: number;
  mutation: Mutation;
}

/** Every place of the diff where an error can be put. */
function spots(lines: readonly string[]): Spot[] {
  const found: Spot[] = [];
  let file = '';
  let next = 0;
  for (const [index, text] of lines.entries()) {
    const hunk = HUNK.exec(text);
    if (text.startsWith('+++ ')) file = text.slice(4).replace(/^b\//, '');
    else if (hunk) next = Number(hunk[1]);
    else if (text.startsWith('+')) {
      const code = text.slice(1);
      const mutation = NOT_CODE.some((kind) => kind.test(file)) || COMMENT.test(code) ? undefined : MUTATIONS.find(({ from }) => from.test(code));
      if (mutation) found.push({ index, file, line: next, mutation });
      next += 1;
    } else if (text.startsWith(' ')) next += 1;
  }
  return found;
}

/** The diff with one error put in it, the same for the same diff and seed; null when it has no place for one. */
export function plant(diff: string, seed: number): Planted | null {
  const lines = diff.split('\n');
  const all = spots(lines);
  const spot = all[seed % Math.max(all.length, 1)];
  if (!spot) return null;
  const { index, file, line, mutation } = spot;
  const changed = lines.with(index, `+${String(lines[index]).slice(1).replace(mutation.from, mutation.to)}`);
  return { diff: changed.join('\n'), file, line, what: mutation.what };
}
