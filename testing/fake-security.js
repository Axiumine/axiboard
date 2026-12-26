// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A stand-in for Apple's /usr/bin/security that keeps its entries in memory, for the tests of keychain-tool.ts and
// secret-box.ts: `find-generic-password -s S -a A -w` (exit 44 when the entry is not there) and `-i` with an
// `add-generic-password -s "S" -a "A" -w KEY` line on its standard input (exit 45 when it is there).
'use strict';

/** @param {{ failFind?: boolean, failAdd?: boolean, hexOf?: (key: string) => string }} [options] */
function fakeSecurity({ failFind = false, failAdd = false } = {}) {
  /** @type {Map<string, string>} */
  const entries = new Map();
  /** @type {{ args: string[], input: string | null }[]} */
  const calls = [];
  const nameOf = (/** @type {string} */ service, /** @type {string} */ account) => `${service}\u0000${account}`;
  async function run(/** @type {string[]} */ args, /** @type {string | null} */ input) {
    calls.push({ args, input });
    if (args[0] === 'find-generic-password') {
      if (failFind) return { code: 36, stdout: '', stderr: 'security: the keychain is locked' };
      const value = entries.get(nameOf(args[2], args[4]));
      return value === undefined
        ? { code: 44, stdout: '', stderr: 'security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.' }
        : { code: 0, stdout: `${value}\n`, stderr: '' };
    }
    const added = /^add-generic-password -s "([^"]*)" -a "([^"]*)" -w ([0-9a-f]+)\n$/.exec(input ?? '');
    if (args.length !== 1 || args[0] !== '-i' || added === null) return { code: 2, stdout: '', stderr: 'security: bad command' };
    if (failAdd) return { code: 1, stdout: '', stderr: 'security: the keychain is read-only' };
    const name = nameOf(added[1], added[2]);
    if (entries.has(name)) return { code: 45, stdout: '', stderr: 'The specified item already exists in the keychain.' };
    entries.set(name, added[3]);
    return { code: 0, stdout: '', stderr: '' };
  }
  return { run, entries, calls };
}

module.exports = { fakeSecurity };
