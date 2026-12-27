// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of a project's files, preload files and settings (overview/readers/files.ts, preload.ts and settings.ts),
// put together from what main.ts has. overview-wiring.ts gives them to the hub with the others.
import os from 'node:os';
import { fieldsOf } from '../../common/unknown-values';
import type { DbModule } from '../main-types';
import { describeOpenedFiles, normalizeOpenedFiles, OPENED_FILES_SETTING } from '../opened-files';
import type { ProjectSessions } from '../overview/project-sessions';
import { addedReader, briefReader, memoryFileReader, pinnedReader, recentReader } from '../overview/readers/files';
import { envReader, restartReader } from '../overview/readers/preload';
import { foldersReader, lspReader, setupReader, spaceReader } from '../overview/readers/settings';
import type { SourceReaders } from '../overview/reading';
import type { ProjectFolder } from '../overview/restart';

export interface FileReadersDeps {
  db: Pick<DbModule, 'getSetting'> & { listProjectFolders: (projectId: string) => ProjectFolder[] };
}

type SourceNames = 'recent' | 'added' | 'pinned' | 'memoryFile' | 'brief' | 'env' | 'restart' | 'lsp' | 'setup' | 'folders' | 'space';

export function fileReaders({ db }: FileReadersDeps, sessions: ProjectSessions): Pick<SourceReaders, SourceNames> {
  const foldersOf = (projectId: string): ProjectFolder[] => db.listProjectFolders(projectId);
  return {
    recent: recentReader,
    added: addedReader,
    pinned: pinnedReader({
      pinned: () => normalizeOpenedFiles(db.getSetting(OPENED_FILES_SETTING)).pinned,
      describe: (files) => describeOpenedFiles(() => ({ pinned: files }), { home: os.homedir() }),
    }),
    memoryFile: memoryFileReader,
    brief: briefReader,
    env: envReader,
    restart: restartReader({ sessions, foldersOf }),
    lsp: lspReader,
    setup: setupReader(() => fieldsOf(db.getSetting('global'))['warnAgentSetup'] !== false),
    folders: foldersReader(foldersOf),
    space: spaceReader,
  };
}
