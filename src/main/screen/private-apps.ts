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
//   inBrowser  in the title of such a page, beside the brands: what browsers call theirs, in each language of Chrome
//   pages      the whole title of the page of Firefox that has them, in the languages it is most used in
//
// A window whose program the system does not name is known by its title alone.
// The small window of a browser's extension has no name of its own, on any
// system: that one is not known.

import { isNameless, lastPartOf, lettersOf } from './names';
import { brands, browsers, inBrowser, pages, words } from './private-apps.json';

/** A window, as far as it is read here. `program` is the id a Mac gives its program: its name there is in the user's language. */
interface Named {
  app: string;
  title: string;
  program?: string;
}

const holdsOne = (name: string, of: readonly string[]): boolean => of.some((brand) => name.includes(brand));
const isOne = (name: string): boolean => holdsOne(lettersOf(name), brands) || words.includes(lettersOf(name)) || words.includes(lastPartOf(name));

/** What a page is called: what follows is the name of the browser. */
const pageOf = (title: string): string => lettersOf(title.replace(/ [-–—|] .*$/su, ''));
const isPage = (title: string): boolean => holdsOne(lettersOf(title), [...brands, ...inBrowser]) || pages.includes(pageOf(title));

export function isPasswordManager({ app, title, program = '' }: Named): boolean {
  if (isOne(app) || isOne(program)) return true;
  if (isNameless({ app }) && isOne(title)) return true;
  return (isNameless({ app }) || holdsOne(lettersOf(app), browsers) || holdsOne(lettersOf(program), browsers)) && isPage(title);
}
