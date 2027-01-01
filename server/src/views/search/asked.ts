// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another view asks the search of a project to look for, as Node Knowledge does for the files its graph leaves
// out, and the search of those files, which is the computer's alone (a phone's search never reads an ignored file).
import type { SearchForm } from '@axiboard/shared/file-search';
import type { SearchResult } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import type { ViewTarget } from '../../ui/contract';

/** The `focusOn` of a search of the ignored files too. */
export const ignoredFocus = ({ query, isRegex, include }: Pick<SearchForm, 'query' | 'isRegex' | 'include'>): Record<string, string> => ({ ignored: '1', query, include, regex: isRegex ? '1' : '' });

/** What the form starts with, as the view was asked. */
export function askedForm(focusOn: ViewTarget['focusOn']): Partial<SearchForm> {
  const query = focusOn?.['query'] ?? '';
  if (!focusOn?.['ignored']) return { query };
  return { query, isRegex: focusOn['regex'] === '1', include: focusOn['include'] ?? '', includeIgnored: true };
}

export async function searchIgnored(link: Link, root: string, options: object): Promise<SearchResult> {
  const answer = await link.computer('search-project-files', root, options);
  if (!answer || answer.error) throw new Error(answer?.error ?? 'That did not work');
  return { ok: true, files: answer.files ?? [], limitHit: !!answer.limitHit };
}
