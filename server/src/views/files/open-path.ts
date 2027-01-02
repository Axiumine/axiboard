// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Open File by Path…": a file of anywhere on the computer, written or dropped on the terminal, added to the Opened
// files list and opened.
import type { Link } from '../../link/link';
import type { Dialogs, Navigation } from '../../ui/contract';
import { openGiven } from '../../ui/open-given';
import { droppedPaths } from './move-in';
import { folderOf } from './save-copy';

/** Asks the paths and opens the files. Answers whether any was added to the list. */
export async function openAskedPath(host: { link: Link; dialogs: Dialogs; navigation: Pick<Navigation, 'open'> }): Promise<boolean> {
  const written = await host.dialogs.prompt({ title: 'Open File by Path', label: 'A path on this computer, such as ~/notes.md', verb: 'open' });
  const paths = droppedPaths(written ?? '').map((one) => folderOf(one));
  return paths.length > 0 && (await openGiven(host, paths));
}
