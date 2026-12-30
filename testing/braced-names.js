// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The names of an import or an export, for the harness that reads the renderer's modules as text (renderer-classic.js).

/**
 * The value names between the braces of an import or an export, each with the one it goes by there (after `as`).
 * @param {string} list
 * @returns {[name: string, as: string][]}
 */
function bracedNames(list) {
  const specs = list.split(',').map((part) => part.trim());
  return specs
    .filter((spec) => spec && !spec.startsWith('type '))
    .map((spec) => {
      const [name = spec, as = name] = spec.split(/\sas\s/);
      return [name.trim(), as.trim()];
    });
}

module.exports = { bracedNames };
