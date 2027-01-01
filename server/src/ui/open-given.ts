// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files named by their path: on the command line of axiboard-server, or written in the interface. Each goes to the top
// of the Opened files list, as a file dropped on the desktop's side bar, and opens in the editor. What cannot be opened
// is said.
import { isList } from '@axiboard/shared/is-record';
import type { Link } from '../link/link';
import type { Dialogs, Navigation } from './contract';
import { messageOf } from './hooks';
import { plainText } from './plain-text';
import { isRecord } from './record';

interface Host {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Pick<Navigation, 'open'>;
}

const textsOf = (value: unknown): string[] => (isList(value) ? value.filter((one) => typeof one === 'string') : []);

const refusals = (value: unknown): string[] => (isList(value) ? value.filter(isRecord).map((one) => `${plainText(String(one['filePath']))}\n${plainText(String(one['reason']))}`) : []);

/** Adds the files and opens them, the first one in front. Answers whether any was. */
export async function openGiven({ link, dialogs, navigation }: Host, paths: readonly string[]): Promise<boolean> {
  try {
    const answer: unknown = await link.computer('add-opened-files', [...paths]);
    const { added, rejected } = isRecord(answer) ? answer : {};
    const refused = refusals(rejected);
    if (refused.length) dialogs.notice(`${refused.length === 1 ? 'This item could not be opened' : 'These items could not be opened'}\n${refused.join('\n')}`, 'error');
    const files = textsOf(added);
    const [first] = files;
    if (first === undefined) return false;
    // One place for all of them: each opened by itself would take the one before off the screen before its tab is made.
    navigation.open('files.listed-editor', { focusOn: { filePath: first, ...(files.length > 1 ? { also: JSON.stringify(files) } : {}) } });
    return true;
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return false;
  }
}
