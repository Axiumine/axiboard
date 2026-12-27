// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rules of the renderer's stylesheets, read as text: jsdom has no layout, so a test that pins a layout fix reads the
// declarations of the rule instead. `rule('.a .b')` is what every flat rule whose selector list holds `.a .b` exactly declares,
// the later rules over the earlier ones.
// This is a smoke pin, not a proof of the layout: it reads declarations, with no specificity, no cascade across selectors and no
// at-rule, so a test built on it still passes when a later or more specific rule overrides what it pins. That the fix holds in the
// app is seen in the app (npm run electron-dev), where each of these fixes was measured.
const fs = require('node:fs');
const path = require('node:path');

const SHEETS = ['style.css', 'factory.css']
  .map((name) => fs.readFileSync(path.join(__dirname, '../src/renderer/legacy', name), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** The commas inside `:is(…)` do not divide a selector list. @param {string} text */
const keepingLists = (text) => text.replace(/\([^()]*\)/g, (list) => list.replaceAll(',', '|'));

/** @param {string} selector @returns {Record<string, string>} */
function rule(selector) {
  /** @type {Record<string, string>} */
  const found = {};
  // Every `selectors { declarations` up to a closing brace: a rule inside an at-rule is one of them too, its at-rule is not.
  for (const block of SHEETS.split('}')) {
    const open = block.lastIndexOf('{');
    if (open === -1) continue;
    const selectors = block.slice(block.lastIndexOf(';', open) + 1, open);
    if (
      !keepingLists(selectors)
        .split(',')
        .map((one) => one.trim())
        .includes(keepingLists(selector))
    )
      continue;
    for (const declaration of block.slice(open + 1).split(';')) {
      const at = declaration.indexOf(':');
      if (at > 0) found[declaration.slice(0, at).trim()] = declaration.slice(at + 1).trim();
    }
  }
  return found;
}

module.exports = { rule };
