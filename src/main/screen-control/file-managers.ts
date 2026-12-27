// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs that show the files of a computer: Finder, the Explorer of
// Windows and those of Linux. What is opened in one of them may be a program,
// which would start though nobody approved it. So whatever may open something
// there is told apart here, by what the system says and never by what whoever
// thinks calls it: in doubt it opens something. Only a folder is no such thing,
// and the field in which a file is given another name, where the system is sure.

import type { HandAct } from '../hands/acts';
import type { Thing } from '../hands/hands';
import type { Keys } from '../hands/keys';
import type { Target } from '../hands/native';
import { isNamed } from '../screen/names';
import { plain } from '../voice/words';

/** What of such a program an act goes to: 'name' is the field to rename a file, and 'one-click' its files where one click may open them. */
export type InFiles = 'files' | 'one-click' | 'menu' | 'name';
export interface Used {
  act: HandAct;
  target: string;
  things: readonly (Thing | null)[];
  inFiles: InFiles | null;
}

/** By the names the systems give them; on Linux most say it themselves as well, in the words of the menus of the desktop. */
const FINDER = 'Finder';
const ON_A_MAC = [FINDER, 'Path Finder', 'ForkLift', 'Commander One', 'Marta', 'Nimble Commander', 'QSpace', 'QSpace Pro'];
const ELSEWHERE = [
  'explorer',
  'Files',
  'TOTALCMD',
  'TOTALCMD64',
  'Total Commander',
  'dopus',
  'Directory Opus',
  'XYplorer',
  'XYplorerFree',
  'FreeCommander',
  'OneCommander',
  'Q-Dir',
  'Double Commander',
  'doublecmd',
  'nautilus',
  'nemo',
  'nemo-desktop',
  'caja',
  'thunar',
  'xfdesktop',
  'pcmanfm',
  'peony',
  'spacefm',
  'dde-file-manager',
  'cosmic-files',
  'xfe',
  'rox',
  'ROX-Filer',
];
/** With the settings KDE and LXQt had for years, or may still have. */
const ONE_CLICK = ['dolphin', 'konqueror', 'krusader', 'pcmanfm-qt'];
const MANAGERS = [...ON_A_MAC, ...ELSEWHERE];
const CATEGORY = 'FileManager';
/** The class of the windows of Windows in which any program opens a file: the menu of a file there can start it too. */
const DIALOG = '#32770';

const OPENS = /\b(?:open|apri|run|esegui|execute|launch|avvia|start)\b/;
/** With any key held under them: some open it in another window. In the lists of GTK the space opens as Enter does. */
const OPENING_KEYS = new Set(['enter', 'space']);
/** On a Mac, and in some of the others. */
const OPENING_WITH_MAIN = new Set(['o', 'down']);

const isOneOf = (app: string, names: readonly string[]): boolean => names.some((name) => isNamed(app, name));
/** How files are moved in it with the keys: Finder cuts none, and moves what was copied; of the others of a Mac nobody knows. */
export function filesMoveBy(app: string): 'cut' | 'copy' | null {
  if (isOneOf(app, [FINDER])) return 'copy';
  return isOneOf(app, [...ELSEWHERE, ...ONE_CLICK]) ? 'cut' : null;
}

/** A Mac may write the name of a program in the user's language, and never its id. */
const isManager = ({ app, program = '', categories = [] }: Target): boolean => [app, program].some((each) => isOneOf(each, MANAGERS)) || categories.includes(CATEGORY);

/** Null outside such a program. */
export function inFilesOf(target: Target): InFiles | null {
  const { kind, isMenu, files } = target;
  const isOneClick = isOneOf(target.app, ONE_CLICK);
  if (!isOneClick && !isManager(target)) return isMenu && kind === DIALOG ? 'menu' : null;
  if (isMenu) return 'menu';
  if (files === 'name') return files;
  return isOneClick ? 'one-click' : 'files';
}

const isOpening = ({ with: held, key }: Keys): boolean => OPENING_KEYS.has(key) || (held.includes('main') && OPENING_WITH_MAIN.has(key));
/** By its name, as far as there is one. */
const saysSo = ({ target, things }: Used): boolean => [target, ...things.map((thing) => thing?.name ?? '')].some((name) => OPENS.test(plain(name)));

function isOpenedBy(used: Used, times: number): boolean {
  if (times > 1 || used.inFiles === 'one-click' || saysSo(used)) return true;
  // A line of a menu that has no name here may be the one that opens.
  return used.inFiles === 'menu' && !used.things.every((thing) => thing?.name);
}

const isFolder = (thing: Thing | null | undefined): boolean => thing?.isFolder === true;
/** Nothing is there that could be a program. */
const isHarmless = ({ things, inFiles }: Used): boolean => inFiles === null || inFiles === 'name' || things.every(isFolder);

/** Whether it may open a file or a program. */
export function mayOpen(used: Used): boolean {
  const { act, things, inFiles } = used;
  if (isHarmless(used)) return false;
  switch (act.act) {
    case 'click':
      return act.button === 'left' && isOpenedBy(used, act.times);
    case 'keys':
      return isOpening(act.keys);
    // A letter is as a click on the line of a menu that has it, and the first space is the key.
    case 'type':
      return inFiles === 'menu' || act.text.startsWith(' ');
    // What falls on a program is opened with it.
    case 'drag':
      return !isFolder(things.at(-1));
    case 'scroll':
      return false;
  }
}
