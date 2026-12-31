// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A style sheet read as text: its --axc-* variables (scripts/css-vars), as palette.css and the themes' style declare
// them, and its rules.

/** Each `--axc-*` variable `css` declares, one to a line: its name, and what stands between its `:` and its `;`. */
const axcDeclarations = (css) =>
  css
    .split(/\r?\n/)
    .map((line) => /^(--axc-[a-z0-9-]+):(.*);$/.exec(line.trimStart()))
    .filter(Boolean)
    .map(([, name, written]) => [name, written]);

/** The `--axc-*` variables `css` declares, by their names, whatever space stands before a value. */
const axcVariables = (css) => Object.fromEntries(axcDeclarations(css).map(([name, written]) => [name, written.trimStart()]));

/** `css` with each variable `palette` has written out, as the app's own look paints it. */
const paintedWith = (palette, css) => css.replace(/var\((--axc-[a-z0-9-]+)\)/g, (whole, name) => palette[name] ?? whole);

/**
 * Each rule of `css` that holds no other: what stands before its `{`, back to the brace before it, and what it declares.
 * One inside an at-rule is one of them, its at-rule is not.
 */
function innermostRules(css) {
  return css
    .split('}')
    .slice(0, -1)
    .flatMap((block) => {
      const parts = block.split('{');
      const selector = parts.at(-2);
      return selector ? [[selector, parts.at(-1)]] : [];
    });
}

module.exports = { axcDeclarations, axcVariables, paintedWith, innermostRules };
