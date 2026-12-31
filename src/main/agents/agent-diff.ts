// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two texts line by line, for the user to read before they say yes to a change: "- " a line taken out, "+ " a line
// added, two spaces one that stays. Every line has its mark, so nothing in a text passes for one.

/** Above this many pairs of changed lines they are not matched: all the old ones go, all the new ones come. */
const MOST_PAIRS = 1_000_000;
/** The unchanged lines shown on each side of a change. */
const AROUND = 2;

/** How many lines the two have in common, in order, from each pair of places on. */
function commonLengths(before: readonly string[], after: readonly string[]): Uint32Array[] {
  let below = new Uint32Array(after.length + 1);
  // From the last line of the old text to its first, then turned round.
  const lengths = [below];
  for (const line of before.toReversed()) {
    const row = new Uint32Array(after.length + 1);
    for (let j = after.length - 1; j >= 0; j -= 1) row[j] = line === after[j] ? Number(below[j + 1]) + 1 : Math.max(Number(below[j]), Number(row[j + 1]));
    lengths.push(row);
    below = row;
  }
  return lengths.reverse();
}

/** The changed middle of two texts, marked. */
function marked(before: readonly string[], after: readonly string[]): string[] {
  if (before.length * after.length > MOST_PAIRS) return [...before.map((line) => `- ${line}`), ...after.map((line) => `+ ${line}`)];
  const lengths = commonLengths(before, after);
  const at = (i: number, j: number): number => Number(lengths[i]?.[j]);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length || j < after.length) {
    if (i < before.length && j < after.length && before[i] === after[j]) {
      out.push(`  ${before[i]}`);
      i += 1;
      j += 1;
    } else if (j >= after.length || (i < before.length && at(i + 1, j) >= at(i, j + 1))) {
      out.push(`- ${before[i]}`);
      i += 1;
    } else {
      out.push(`+ ${after[j]}`);
      j += 1;
    }
  }
  return out;
}

/** Long runs of unchanged lines written as their count. */
function folded(lines: readonly string[]): string[] {
  const isChange = lines.map((line) => !line.startsWith('  '));
  const isShown = lines.map((_, at) => isChange.slice(Math.max(0, at - AROUND), at + AROUND + 1).includes(true));
  const out: string[] = [];
  let hidden = 0;
  const close = (): void => {
    if (hidden) out.push(`  [${hidden} unchanged ${hidden === 1 ? 'line' : 'lines'}]`);
    hidden = 0;
  };
  lines.forEach((line, at) => {
    if (!isShown[at]) {
      hidden += 1;
      return;
    }
    close();
    out.push(line);
  });
  close();
  return out;
}

export function lineDiff(before: string, after: string): string {
  const [old, next] = [before ? before.split('\n') : [], after ? after.split('\n') : []];
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old.at(-1 - tail) === next.at(-1 - tail)) tail += 1;
  const same = (lines: readonly string[]): string[] => lines.map((line) => `  ${line}`);
  const middle = marked(old.slice(head, old.length - tail), next.slice(head, next.length - tail));
  return folded([...same(old.slice(0, head)), ...middle, ...same(old.slice(old.length - tail))]).join('\n');
}
