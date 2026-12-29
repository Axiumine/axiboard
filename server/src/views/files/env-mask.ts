// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A local.sh with its values hidden. Only names, comments and empty lines show: any other line may carry a value (the
// next line of a quoted one, a command), so it is hidden whole.

const HIDDEN = '••••';
const NAME = /^[A-Za-z_]\w*$/;

/** Where the value of a line that sets a name starts, after `export` and a comment mark if any; 0 for another line. */
function valueStart(line: string): number {
  const at = line.indexOf('=');
  const before = line.slice(0, Math.max(at, 0)).trimStart();
  const name = before
    .replace(/^#/, '')
    .trimStart()
    .replace(/^export\s+/, '')
    .replace(/\+$/, '');
  return NAME.test(name) ? at + 1 : 0;
}

/** The quote a value leaves open for the next line, '' when it closes all it opens. */
function openQuote(text: string, open: string): string {
  let quote = open;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === '\\' && quote !== "'") at += 1;
    else if (quote) quote = char === quote ? '' : quote;
    else if (char === '"' || char === "'") quote = char;
  }
  return quote;
}

const isShown = (line: string): boolean => line.trim() === '' || line.trimStart().startsWith('#');

/** One line, and the quote it leaves open. */
function maskLine(line: string, open: string): { shown: string; open: string } {
  if (open) return { shown: HIDDEN, open: openQuote(line, open) };
  const start = valueStart(line);
  if (start) {
    const name = line.slice(0, start);
    const value = line.slice(start);
    return { shown: value ? `${name}${HIDDEN}` : name, open: name.includes('#') ? '' : openQuote(value, '') };
  }
  return { shown: isShown(line) ? line : HIDDEN, open: isShown(line) ? '' : openQuote(line, '') };
}

export function maskEnv(content: string): string {
  let open = '';
  return content
    .split('\n')
    .map((line) => {
      const masked = maskLine(line, open);
      open = masked.open;
      return masked.shown;
    })
    .join('\n');
}
