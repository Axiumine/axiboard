// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a Word file asks for its changes to be tracked: it says so in its settings.
import { strFromU8, unzipSync } from 'fflate';

export function isTracked(bytes: ArrayBuffer): boolean {
  try {
    const parts = unzipSync(new Uint8Array(bytes), { filter: (file) => file.name === 'word/settings.xml' });
    const settings = parts['word/settings.xml'];
    const element = settings && /<w:trackRevisions\b[^>]*>/.exec(strFromU8(settings));
    return !!element && !/w:val="(?:0|false|off)"/.test(element[0]);
  } catch {
    return false;
  }
}
