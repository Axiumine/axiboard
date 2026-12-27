// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project's Mercurial repositories are like. repo-parts.ts reads them, each by itself, and has them watched.
import type { HgSource, HgState } from '../../../../shared/src/overview/sources-git';
import { MERCURIAL_MISSING, readHgState, toldByHg } from '../hg-read';
import type { SourceReader } from '../reading';
import { readParts } from '../repo-parts';
import { FILES_MS } from './git';

export const hgReader: SourceReader<HgSource, 'heavy'> = {
  kind: 'heavy',
  maxAge: FILES_MS,
  events: [],
  watches: 'files',
  read: (_project, tools) =>
    readParts<HgState>(tools, {
      none: 'No Mercurial repositories',
      services: { hg: { signIn: MERCURIAL_MISSING, read: async ({ path }, _ask, within) => ({ items: [await toldByHg(() => readHgState(path, within))], total: 1 }) } },
    }),
};
