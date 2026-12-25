// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The programs that no mouse and no key of Axiboard's ever touches, whatever
// plan the user approved: what runs commands, the settings of the system, what
// asks for a password or a permission, what opens other programs, a computer in
// a window, and Axiboard itself. In doubt, no: an editor with a terminal in it
// is left out whole, since nobody can tell which part of it has the keyboard.
//
// The lists are of names: a program they do not have is not known, and the guide
// says so. They are in a file of their own because the Mac's program
// (mac/screen) reads them too. In each, 'brands' may be anywhere in a name, and
// 'words' are the whole name, or the last part of an id. A plan names an app as
// the user does, so what comes with a system is there in the main languages too.

import { keysOf } from '../../common/unknown-values';
import { lastPartOf, lettersOf } from '../screen/names';
import { isPasswordManager } from '../screen/private-apps';
import type { Target } from './native';
import apps from './never-apps.json';

/** What of a window tells what it is. `program` is the id a Mac gives its program; `kind`, on Windows, the class of the window, `isAbove` whether it runs as an administrator, and `files` where it is in one that shows files; `categories`, on Linux, what the program says it is for. */
export interface Touched { app: string; title: string; program?: string; kind?: string; isAbove?: true; files?: NonNullable<Target['files']>; categories?: readonly string[]; isOurs: boolean }

/** Why it is never touched, for the user. */
export const NEVER = {
  ours: 'It is Axiboard itself.',
  passwords: 'It keeps passwords.',
  commands: 'It can run commands.',
  settings: 'It changes the system, or what is installed.',
  asks: 'It asks for a password or a permission, and only you answer that.',
  opens: 'It opens other programs.',
  elsewhere: 'What is in it is another computer.',
  unknown: 'The system does not say which program it is.',
  above: 'It runs as an administrator, and Windows lets no other program use it.',
  address: 'Of a window with files only the files may be used: what is written in its address can run a command.',
} as const;
export type Never = keyof typeof NEVER;

/** The consoles of Windows, and the editor of the macros of Office, whichever program they are in. */
const KINDS_WITH_COMMANDS = ['ConsoleWindowClass', 'CASCADIA_HOSTING_WINDOW_CLASS', 'PseudoConsoleWindow', 'wndclass_desked_gsk'];
/** The files of Windows are in one of these; its bar, its desktop and "Run" are the same program. */
export const WINDOWS_OF_FILES: readonly string[] = ['CabinetWClass', 'ExploreWClass'];
/** The keys that go to the address, by their names in keys.ts: what is typed next would be written there. */
const TO_THE_ADDRESS = ['main+l', 'alt+d', 'f4'];
/** The words of the menus of a Linux desktop: they tell of a program whose name nobody listed here. */
const CATEGORIES = new Map<string, Never>([['TerminalEmulator', 'commands'], ['IDE', 'commands'], ['RemoteAccess', 'elsewhere'], ['PackageManager', 'settings'], ['Settings', 'settings']]);
const FOR_DEVELOPERS = /^(devtools|developer tools)\b/i;

interface Names { brands: readonly string[]; words: readonly string[] }
/** Without the accents, which each system writes its own way, and a person may leave out. */
const bare = (name: string): string => name.normalize('NFKD');
const inLetters = ({ brands, words }: Names): Names => ({ brands: brands.map(each => lettersOf(bare(each))), words: words.map(each => lettersOf(bare(each))) });
const LISTS = keysOf(apps).map(why => ({ why, names: inLetters(apps[why]) }));

const isOne = (name: string, { brands, words }: Names): boolean =>
  brands.some(brand => lettersOf(bare(name)).includes(brand)) || words.includes(lettersOf(bare(name))) || words.includes(lastPartOf(bare(name)));

/** What the class of a window tells, on Windows, that the name of its program does not. */
function whyByKind({ app, title, kind }: Touched): Never | null {
  if (kind === undefined) return null;
  if (KINDS_WITH_COMMANDS.includes(kind)) return 'commands';
  if (lettersOf(app) !== 'explorer') return null;
  if (!WINDOWS_OF_FILES.includes(kind)) return 'opens';
  // The control panel is shown as a folder is, and says what it is in its title.
  return apps.settings.brands.some(brand => lettersOf(bare(title)).includes(lettersOf(bare(brand)))) ? 'settings' : null;
}

const whyByFiles = (files: Touched['files'], keys: readonly string[]): Never | null =>
  files === 'address' || (files !== undefined && TO_THE_ADDRESS.includes(keys.join('+'))) ? 'address' : null;

function whyByName({ app, title, program = '' }: Touched): Never | null {
  if (!lettersOf(app) && !lettersOf(program)) return 'unknown';
  if (FOR_DEVELOPERS.test(title)) return 'commands';
  return LISTS.find(({ names }) => isOne(app, names) || isOne(program, names))?.why ?? (isPasswordManager({ app, title, program }) ? 'passwords' : null);
}

const whyByCategory = (categories: readonly string[] = []): Never | null => categories.map(category => CATEGORIES.get(category)).find(why => why !== undefined) ?? null;

/** Why no hand may touch this window, or press these keys in it; null when it may, if the plan says so. */
export function whyNever(window: Touched, keys: readonly string[] = []): Never | null {
  if (window.isOurs || lettersOf(window.app).startsWith('axiboard')) return 'ours';
  return whyByKind(window) ?? whyByName(window) ?? (window.isAbove ? 'above' : whyByFiles(window.files, keys)) ?? whyByCategory(window.categories);
}
