// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Replace across files: it asks first, then says how many and which files were left alone.
import { replaceOpts, replaceReport, replaceTargets, type SearchFile, type SearchForm, type SearchMatch } from '@axiboard/shared/file-search';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';

export interface ReplaceScope {
  readonly path?: string;
  readonly match?: Pick<SearchMatch, 'line' | 'column'>;
}

export interface Replacing {
  readonly root: string;
  readonly form: SearchForm;
  readonly files: SearchFile[];
  readonly scope: ReplaceScope;
}

function whereText({ path, match }: ReplaceScope): string {
  if (path === undefined) return 'in every result shown';
  return match ? `at ${path}:${match.line}` : `in ${path}`;
}

const counted = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** Answers whether files were changed, so that the search is run again. */
export async function replaceInFiles(host: { link: Link; dialogs: Dialogs }, { root, form, files, scope }: Replacing): Promise<boolean> {
  const targets = replaceTargets(files, scope);
  const count = targets.reduce((sum, target) => sum + target.matches.length, 0);
  if (!count) return false;
  const into = form.replace === '' ? 'nothing (it is deleted)' : `“${form.replace}”`;
  const yes = await host.dialogs.confirm({
    title: `Replace ${counted(count, 'match', 'matches')} in ${counted(targets.length, 'file', 'files')}?`,
    text: `“${form.query}” becomes ${into} ${whereText(scope)}. This changes files on the computer.`,
    yes: 'Replace',
    danger: true,
  });
  if (!yes) return false;
  try {
    const report = replaceReport(await act(host.link, 'replace-in-project-files', root, replaceOpts(form, targets)));
    host.dialogs.notice(report.message ? `${report.title}\n${report.message}` : report.title, report.message ? 'error' : 'info');
  } catch (error) {
    host.dialogs.notice(messageOf(error), 'error');
  }
  return true;
}
