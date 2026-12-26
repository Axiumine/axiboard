// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The git-mq that the packed app carries (resources/bin, scripts/after-pack-git-mq.js; macOS and Linux). The hooks
// written in a repository name the program, and the app's own folder can go: the app is moved or removed, or runs from
// a place that changes at every start (an AppImage, a disk image, a translocated macOS app). So the program is copied
// to the data folder, which stays, and runs from there.

import fs from 'fs';
import os from 'os';
import path from 'path';

const copied = new Set<string>();

/** The copy in the data folder, made once for each run of the app. */
function keptCopy(source: string, env: NodeJS.ProcessEnv): string {
  const dataDir = env.AXIBOARD_DATA_DIR ? path.resolve(env.AXIBOARD_DATA_DIR) : path.join(os.homedir(), '.axiboard');
  const target = path.join(dataDir, 'bin', 'git-mq');
  if (copied.has(target) && fs.existsSync(target)) return target;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  // Renamed into place: a drain that still runs the older one keeps its file.
  fs.copyFileSync(source, `${target}.new`);
  fs.chmodSync(`${target}.new`, 0o700);
  fs.renameSync(`${target}.new`, target);
  copied.add(target);
  return target;
}

/** Where the git-mq of the app runs from, or null when this copy of the app carries none. */
export function bundledGitMq(env: NodeJS.ProcessEnv, resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath): string | null {
  const inApp = resourcesPath ? path.join(resourcesPath, 'bin', 'git-mq') : null;
  if (!inApp || !fs.existsSync(inApp)) return null;
  try {
    return keptCopy(inApp, env);
  } catch {
    // The data folder cannot be written: the program still runs from the app.
    return inApp;
  }
}
