// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files from elsewhere on the computer moved into a folder of the tree, as the desktop moves those dropped on it. A file
// dropped on a terminal writes its path, quoted or with its spaces escaped: both are read.
import path from 'node:path';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { folderOf } from './save-copy';
import { moveEntry, type Explorer } from './tree-commands';

interface Word {
  text: string;
  /** The quote it is inside of, '' for none. */
  quote: string;
  there: boolean;
}

function take(word: Word, char: string, next: string): number {
  if (char === word.quote) {
    word.quote = '';
    return 1;
  }
  if (word.quote === '' && (char === "'" || char === '"')) {
    word.quote = char;
    word.there = true;
    return 1;
  }
  const escaped = char === '\\' && word.quote !== "'" && next !== '';
  word.text += escaped ? next : char;
  word.there = true;
  return escaped ? 2 : 1;
}

/** The paths written, as a shell would read them. */
export function droppedPaths(written: string): string[] {
  const paths: string[] = [];
  let word: Word = { text: '', quote: '', there: false };
  for (let at = 0; at < written.length;) {
    const char = written.charAt(at);
    if (word.quote === '' && /\s/.test(char)) {
      if (word.there) paths.push(word.text);
      word = { text: '', quote: '', there: false };
      at += 1;
    } else at += take(word, char, written.charAt(at + 1));
  }
  return word.there ? [...paths, word.text] : paths;
}

/** Asks the paths and moves them, one after the other. Answers whether the tree has to be read again. */
export async function moveFilesHere(explorer: Explorer, folder: string): Promise<boolean> {
  const { dialogs } = explorer;
  const written = await dialogs.prompt({ title: 'Move files here', verb: 'move', label: `Paths on this computer, moved into ${plainText(folder) || 'the root folder'}` });
  const paths = droppedPaths(written ?? '');
  const failed: string[] = [];
  for (const one of paths) {
    const full = folderOf(one);
    await moveEntry(explorer, path.dirname(full), path.basename(full), folder).catch((error: unknown) => failed.push(`${plainText(one)}: ${messageOf(error)}`));
  }
  if (failed.length) dialogs.notice(failed.join('\n'), 'error');
  return paths.length > 0;
}
