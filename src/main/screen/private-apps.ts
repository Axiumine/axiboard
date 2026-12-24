// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which windows keep the user's passwords. With one of them on the screen no
// session looks at anything, not even at another window. The list is of names:
// a program it does not have is not known, and the guide says so. It is in a
// file of its own because the Mac's program (mac/screen) reads it too.
//
//   brands     the letters of a name that nothing else has: they may be anywhere in it (org.keepassxc.KeePassXC, bitwarden-desktop)
//   words      those that are an everyday word: only as the whole name, or the last part of an id (org.gnome.World.Secrets)
//   browsers   where a manager may be a page
//   inBrowser  in the title of such a page, beside the brands

import { lastPartOf, lettersOf } from './names';
import { brands, browsers, inBrowser, words } from './private-apps.json';

/** A window, as far as it is read here. `program` is the id a Mac gives its program: its name there is in the user's language. */
interface Named { app: string; title: string; program?: string }

const holdsOne = (name: string, of: readonly string[]): boolean => of.some(brand => name.includes(brand));
const isOne = (name: string): boolean => holdsOne(lettersOf(name), brands) || words.includes(lettersOf(name)) || words.includes(lastPartOf(name));

export function isPasswordManager({ app, title, program = '' }: Named): boolean {
  if (isOne(app) || isOne(program)) return true;
  return (holdsOne(lettersOf(app), browsers) || holdsOne(lettersOf(program), browsers)) && holdsOne(lettersOf(title), [...brands, ...inBrowser]);
}
