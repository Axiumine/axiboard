// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone reaches of the computer's files: those inside a project's folder or one
// attached to it (remote-files.ts), with the plan's three files answered from the database
// (remote-plan.ts), and the sidebar's Files tab one file at a time (remote-listed-files.ts): the
// opened and pinned ones and the agent files main last answered a phone with. Moved from main.ts
// unchanged.

import { present } from '../../common/unknown-values';
import { createPhoneFiles } from '../remote-files';
import { createListedFiles } from '../remote-listed-files';
import { withPlanFiles } from '../remote-plan';
import { planPathForPhone } from '../plans-source';
import type { MemoriesAnswer } from '../../../shared/src/remote/dto-files';
import type { DbModule, RegistryModule } from '../main-types';

export interface PhoneFilesWiringDeps {
  dbModule: Pick<DbModule, 'listProjects' | 'listAllProjectFolders'>;
  /** The plans folder of each Claude account: a phone reads and saves the plan a session wrote. */
  claudePlanDirs: () => string[];
  shell: Parameters<typeof createPhoneFiles>[0]['shell'];
  uploadsDir: string;
  getHandler: RegistryModule['getHandler'];
  readOpenedFilesState: () => { opened: { filePath: string }[]; pinned: string[] };
  projects: Parameters<typeof withPlanFiles>[1]['projects'] & { phoneEnvFilePath: (projectPath: string, relativePath: string) => string };
}

/** The memories as their handler answers them, read with care: a list that is missing has no file. */
interface ListedMemories {
  global?: { files?: { filePath: string }[] } | null;
  projects?: { files?: { filePath: string }[] | null }[] | null;
}

function memoryPaths(memories: ListedMemories): string[] {
  return [...(memories.global?.files || []), ...(memories.projects || []).flatMap((project) => project.files || [])].map((file) => file.filePath);
}

/** The agent files a phone was last answered with, and the files its Files tab may read, save and pin. */
function createPhoneListedFiles({ getHandler, readOpenedFilesState }: PhoneFilesWiringDeps) {
  let phoneMemoryPaths: string[] | null = null;
  function phoneMemories(): MemoriesAnswer {
    const memories = present(getHandler('get-memories'), 'handler of get-memories').fn(null);
    phoneMemoryPaths = memoryPaths(memories);
    return memories;
  }
  const phoneMemoryFiles = (): string[] => phoneMemoryPaths || memoryPaths(phoneMemories());
  const listed = (): string[] => {
    const state = readOpenedFilesState();
    return [...state.opened.map((entry) => entry.filePath), ...state.pinned, ...phoneMemoryFiles()];
  };
  const listedFiles = createListedFiles({
    listed,
    pinnable: () => [...readOpenedFilesState().opened.map((entry) => entry.filePath), ...phoneMemoryFiles()],
  });
  return { phoneMemories, listedFiles, isListed: (filePath: string): boolean => listed().includes(filePath) };
}

/** A phone's files, with the plan's three files answered from the database. */
function createPlanFiles(phoneFiles: ReturnType<typeof createPhoneFiles>, roots: () => string[], { projects, claudePlanDirs }: PhoneFilesWiringDeps) {
  return withPlanFiles(
    {
      'read-project-file': (_client, projectPath, relativePath) => phoneFiles.read(projectPath, projects.phoneEnvFilePath(projectPath, relativePath)),
      'read-project-file-chunk': (_client, projectPath, relativePath, offset) => phoneFiles.chunk(projectPath, relativePath, offset),
      'save-project-file': (_client: unknown, projectPath: string, ...rest: [relativePath: string, content: string, expectedVersion?: string]) => {
        const [relativePath, content, expectedVersion] = rest;
        return phoneFiles.save(projectPath, projects.phoneEnvFilePath(projectPath, relativePath), content, expectedVersion);
      },
      'locate-file': (_client, filePath, cwd) => phoneFiles.locate(planPathForPhone(filePath, claudePlanDirs()), cwd),
    },
    { projects, roots },
  );
}

export function createPhoneFileAccess(deps: PhoneFilesWiringDeps) {
  const { dbModule, claudePlanDirs, shell, uploadsDir } = deps;
  const phoneRoots = () => [...dbModule.listProjects().map((p) => p.root), ...dbModule.listAllProjectFolders().map((f) => f.path)];
  const phoneFiles = createPhoneFiles({ roots: phoneRoots, readRoots: claudePlanDirs, shell, uploadsDir });
  const listed = createPhoneListedFiles(deps);
  const phonePlanFiles = createPlanFiles(phoneFiles, phoneRoots, deps);
  return { phoneRoots, readRoots: () => [...phoneRoots(), ...claudePlanDirs()], phoneFiles, phonePlanFiles, ...listed };
}
