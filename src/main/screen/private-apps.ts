// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which windows keep the user's passwords. With one of them on the screen no
// session looks at anything, not even at another window. The list is of names:
// a program it does not have is not known, and the guide says so.

import { lastPartOf, lettersOf } from './names';

/** A window, as far as it is read here. */
interface Named { app: string; title: string }

// The letters of a name that nothing else has: they may be anywhere in it (org.keepassxc.KeePassXC, bitwarden-desktop).
const BRANDS = [
  '1password', 'bitwarden', 'buttercup', 'dashlane', 'enpass', 'keepass', 'keeperpassword', 'keychainaccess', 'kwalletmanager', 'lastpass', 'macpass',
  'nordpass', 'padloc', 'passbolt', 'passwordsafe', 'protonpass', 'psono', 'qtpass', 'roboform', 'seahorse', 'stickypassword', 'zohovault',
];
// Those that are an everyday word: only as the whole name, or the last part of an id (org.gnome.World.Secrets).
const WORDS = new Set(['authy', 'keeper', 'passwords', 'secrets', 'strongbox']);
const BROWSERS = ['arc', 'brave', 'chrome', 'chromium', 'edge', 'firefox', 'librewolf', 'opera', 'safari', 'vivaldi', 'zen'];
const IN_A_BROWSER = [...BRANDS, 'googlepasswordmanager', 'keepersecurity'];

const holdsOne = (name: string, of: readonly string[]): boolean => of.some(brand => name.includes(brand));

export function isPasswordManager({ app, title }: Named): boolean {
  const name = lettersOf(app);
  if (holdsOne(name, BRANDS) || WORDS.has(name) || WORDS.has(lastPartOf(app))) return true;
  return holdsOne(name, BROWSERS) && holdsOne(lettersOf(title), IN_A_BROWSER);
}
