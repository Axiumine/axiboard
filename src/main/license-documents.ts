// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// license-documents.js — the licences the app shows (Settings › About &
// licenses, and Licenses… in the app menu): its own and those of the
// software it ships. scripts/after-pack-licenses.js puts the files in the app.
//
// The credits of the speech models, which it downloads, and the thanks to the
// projects that gave an idea are written here.
//
// The window asks for a document by its id, one of the list below: it never
// names a file. They are shown as text, except Chromium's 19 MB page, which
// opens outside the app.

import fs from 'fs';
import path from 'path';
import { INSPIRED_BY, INSPIRED_BY_TITLE } from '../../shared/src/inspired-by';
import { modelNotices } from './speech/notices';

// The About panel's text: the copyright of the packed app (package.json, build.copyright).
export const ABOUT = {
  copyright: 'Copyright © 2026 Vincenzo Favara and Giovanni Manzoni',
};

const UNKNOWN = { error: 'There is no such document.' };
const MISSING = { error: 'This document is not in this copy of the app. Every packed app has it; from the source, npm run bundle makes the third-party notices.' };

interface LicenseDocumentsOptions {
  packaged: boolean;
  platform: string;
  /** process.arch: the app for Windows on Arm carries no herdr-core. */
  arch?: string;
  resourcesPath: string;
  execDir: string;
  appDir: string;
  /** Electron's shell.openPath: resolves to an error message, or '' when it opened. */
  openPath: (file: string) => Promise<string>;
}

interface LicenseDocument {
  id: string;
  title: string;
  kind: 'text' | 'page';
  file: string;
  /** What to show when it is written by the app itself, and no file has it. */
  text?: string;
}

/** The documents of this app, where this system's copy of it has them. */
function documentsOf({ packaged, platform, arch = 'x64', resourcesPath, execDir, appDir }: Omit<LicenseDocumentsOptions, 'openPath'>): LicenseDocument[] {
  const licenses = (...parts: string[]) => path.join(resourcesPath, 'licenses', ...parts);
  const source = (...parts: string[]) => path.join(appDir, ...parts);
  // Electron's own: electron-builder leaves them beside the program, but not on a Mac.
  const electron = (onMac: string, beside: string) => {
    if (!packaged) return source('node_modules', 'electron', 'dist', onMac);
    return platform === 'darwin' ? licenses('electron', onMac) : path.join(execDir, beside);
  };
  return (
    [
      { id: 'product', title: 'Axiboard', file: packaged ? licenses('LICENSE.txt') : source('LICENSE') },
      { id: 'third-party', title: 'Third-party software', file: packaged ? licenses('THIRD-PARTY-NOTICES.txt') : source('build', 'licenses', 'THIRD-PARTY-NOTICES.txt') },
      // Thanks, not a licence: none of their code is here.
      { id: 'inspired-by', title: INSPIRED_BY_TITLE, file: '', text: INSPIRED_BY },
      // herdr-core has no build for Windows on Arm, so that app does not carry it (scripts/after-pack-herdr.js).
      ...(platform === 'win32' && arch !== 'x64'
        ? []
        : [
            { id: 'herdr-core', title: 'herdr-core', file: licenses('herdr-core', 'LICENSE') },
            { id: 'herdr-core-notices', title: 'Software in herdr-core', file: licenses('herdr-core', 'THIRD-PARTY-NOTICES') },
          ]),
      { id: 'gh', title: 'GitHub CLI', file: path.join(resourcesPath, 'bin', 'gh.LICENSE') },
      { id: 'glab', title: 'GitLab CLI', file: path.join(resourcesPath, 'bin', 'glab.LICENSE') },
      // The merge queue's program is not on Windows (scripts/after-pack-git-mq.js).
      ...(platform === 'win32' ? [] : [{ id: 'git-mq', title: 'git-mq', file: path.join(resourcesPath, 'bin', 'git-mq.LICENSE') }]),
      // The app downloads them when asked and does not carry them; there is no dictation on Windows on Arm.
      ...(platform === 'win32' && arch !== 'x64' ? [] : [{ id: 'speech-models', title: 'Speech models', file: '', text: modelNotices() }]),
      { id: 'electron', title: 'Electron', file: electron('LICENSE', 'LICENSE.electron.txt') },
      { id: 'chromium', title: 'Chromium and FFmpeg', kind: 'page', file: electron('LICENSES.chromium.html', 'LICENSES.chromium.html') },
    ] as Array<Omit<LicenseDocument, 'kind'> & { kind?: 'page' }>
  ).map((document): LicenseDocument => ({ kind: 'text', ...document }));
}

/** { list, read, open } over the documents of this app; openPath is Electron's shell.openPath. */
export function createLicenseDocuments({ openPath, ...options }: LicenseDocumentsOptions) {
  const documents = documentsOf(options);
  const find = (id: unknown, kind: LicenseDocument['kind']) => documents.find((document) => document.id === id && document.kind === kind);

  return {
    list: () => documents.map(({ id, title, kind, file, text }) => ({ id, title, kind, available: text !== undefined || fs.existsSync(file) })),

    read(id: unknown) {
      const document = find(id, 'text');
      if (!document) return UNKNOWN;
      try {
        return { text: document.text ?? fs.readFileSync(document.file, 'utf8') };
      } catch {
        return MISSING;
      }
    },

    async open(id: unknown) {
      const document = find(id, 'page');
      if (!document) return UNKNOWN;
      if (!fs.existsSync(document.file)) return MISSING;
      const error = await openPath(document.file);
      return error ? { error } : { ok: true };
    },
  };
}
