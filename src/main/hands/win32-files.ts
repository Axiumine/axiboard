// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The windows of Windows that show files: those of its Explorer, and the ones
// in which each program opens or saves a file. Above the files is the address of
// their folder, and what is written there is run, as in "Run". So of Explorer
// only the list of the files may be used, the field to rename one with it; of
// the others all but the address. What is not known is as the address.

import type { Target } from './native';
import { WINDOWS_OF_FILES } from './never';

const LIST = 'SHELLDLL_DefView';
const ADDRESS = 'Address Band Root';
/** What opens under a field with what was written there before: under the address, a click on a line of it runs it. */
export const SUGGESTIONS = 'Auto-Suggest Dropdown';
/** In the list, the name of a file while it is changed. */
const NAME = 'Edit';
const DIALOG = '#32770';
/** Right in a dialog that has an address: what holds the files, and what holds the address. */
const [FILES, BAR] = ['DUIViewWndClassName', 'WorkerW'];
/** What of such a dialog may have the keys: the files, the name of one, and the buttons. */
const BESIDE = [FILES, 'ComboBoxEx32', 'ComboBox', 'Edit', 'Button'];

interface Part {
  /** The classes of it and of all it is in, up to the window and without it. */
  kinds: readonly string[];
  /** It is what the keys go to, and not what is clicked. */
  hasKeys: boolean;
  /** Whether there is one of this class right in the window. */
  has: (kind: string) => boolean;
}

const inList = ([kind]: readonly string[]): Target['files'] => (kind === NAME ? 'name' : 'list');

/** `window`: its class. Undefined for one that shows no files. */
export function filesOf(window: string, { kinds, hasKeys, has }: Part): Target['files'] {
  const isList = kinds.includes(LIST);
  if (WINDOWS_OF_FILES.includes(window)) return isList ? inList(kinds) : 'address';
  if (window !== DIALOG || ![FILES, BAR].some(has)) return undefined;
  const isKnown = isList || !hasKeys || BESIDE.includes(kinds.at(-1) ?? '');
  return isKnown && ![ADDRESS, SUGGESTIONS].some((each) => kinds.includes(each)) ? 'list' : 'address';
}
