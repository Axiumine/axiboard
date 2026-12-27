// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a factory job: `<root>/<projectId>/<jobId>/`, where each stage
// leaves its markdown, log, patch or json (item.md, spec.md, round-1/checks.md...).
// Ids and names are checked here, so nothing a job or a page says can leave the folder.
import fs from 'fs';
import path from 'path';
import { writeFileThrough } from '../atomic-write';
import { codeOf } from '../../common/unknown-values';

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
const FOLDER_PATTERN = /^[a-z0-9-]+$/;
const FILE_PATTERN = /^[a-z0-9-]+\.(md|log|patch|json)$/;

/** A file name, in a round folder or not: `checks.md`, `round-2/checks.md`. */
function isName(name: string): boolean {
  const parts = name.split('/');
  const file = String(parts.pop());
  return parts.length <= 1 && parts.every((part) => FOLDER_PATTERN.test(part)) && FILE_PATTERN.test(file);
}

export interface JobFiles {
  dir(projectId: string, jobId: string): string;
  write(projectId: string, jobId: string, name: string, text: string): void;
  /** The text of a file, or null when there is none. */
  read(projectId: string, jobId: string, name: string): string | null;
  /** The files of the job, relative to its folder, sorted. */
  list(projectId: string, jobId: string): string[];
  /** Deletes the files of a job, or of every job of a project, with the conversations kept for them. */
  remove(projectId: string, jobId?: string): void;
  /** Deletes the conversation kept for a job's builder (the job ended). */
  forgetSession(projectId: string, jobId: string): void;
}

/**
 * Where the conversation of a job's OpenCode builder is kept between rounds: `<data>/factory/opencode/<projectId>/<jobId>`, beside
 * the jobs' folder and outside the job folder, which the judges read.
 */
function builderStateDir(jobDir: string): string {
  return path.join(jobDir, '..', '..', '..', 'opencode', path.basename(path.dirname(jobDir)), path.basename(jobDir));
}

function checkIds(projectId: string, jobId: string): void {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one anchored character class
  if (!ID_PATTERN.test(projectId)) throw new Error(`Not a project id: ${JSON.stringify(projectId)}.`);
  if (!ID_PATTERN.test(jobId)) throw new Error(`Not a job id: ${JSON.stringify(jobId)}.`);
}

function checkName(name: string): void {
  if (!isName(name)) throw new Error(`Not a job file name: ${JSON.stringify(name)}.`);
}

/** The files under `base` as relative names with `/`, one folder deep at most. */
function filesUnder(base: string, prefix = ''): string[] {
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base, { withFileTypes: true }).flatMap((entry) => {
    const name = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return prefix === '' ? filesUnder(path.join(base, entry.name), `${name}/`) : [];
    return entry.isFile() && isName(name) ? [name] : [];
  });
}

const removeTreeAt = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true });

export function createJobFiles(root: string): JobFiles {
  const dir = (projectId: string, jobId: string): string => {
    checkIds(projectId, jobId);
    return path.join(root, projectId, jobId);
  };
  return {
    dir,
    write(projectId, jobId, name, text) {
      checkName(name);
      const file = path.join(dir(projectId, jobId), ...name.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeFileThrough(file, text);
    },
    read(projectId, jobId, name) {
      checkName(name);
      try {
        return fs.readFileSync(path.join(dir(projectId, jobId), ...name.split('/')), 'utf8');
      } catch (err) {
        if (codeOf(err) === 'ENOENT') return null;
        throw err;
      }
    },
    list(projectId, jobId) {
      return filesUnder(dir(projectId, jobId)).sort((a, b) => Number(a > b) - Number(a < b));
    },
    remove(projectId, jobId) {
      const target = dir(projectId, jobId ?? 'any');
      const state = builderStateDir(target);
      for (const one of [target, state]) removeTreeAt(jobId === undefined ? path.dirname(one) : one);
    },
    forgetSession(projectId, jobId) {
      removeTreeAt(builderStateDir(dir(projectId, jobId)));
    },
  };
}

export { builderStateDir };
