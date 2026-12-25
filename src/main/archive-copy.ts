// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copies a folder of the app's own files out of app.asar. Electron lets the
// archive be read as folders and files, but not by fs.cp and fs.cpSync: those
// say that what is inside is not there (seen with Electron 43).

import fs from 'fs';
import path from 'path';

function copyFolder(from: string, to: string): void {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const [source, target] = [path.join(from, entry.name), path.join(to, entry.name)];
    if (entry.isDirectory()) copyFolder(source, target);
    else fs.writeFileSync(target, fs.readFileSync(source));
  }
}

/** `to` is there only once all of it is: a copy that stopped half way is made again the next time. */
export function copyFromArchive(from: string, to: string): void {
  const making = `${to}.new`;
  copyFolder(from, making);
  fs.renameSync(making, to);
}
