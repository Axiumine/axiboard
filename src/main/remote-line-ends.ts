// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The line ends of a file, chosen on a paired device. A device's editor gives every text back with LF, so a save of its own
// never changes them (text-line-ends.ts): the choice is a thing apart, made on the file as it is saved, and only while it
// still has the bytes the device read.

import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import type { DraftPlace } from '../../shared/src/remote/dto-drafts';
import { withLineEnds, type LineEnds } from '../../shared/src/line-ends';
import { messageOf } from '../common/unknown-values';
import { ownWrite } from './agent-setup/own-writes';
import { writeFileThrough } from './atomic-write';
import { isViewableFile, previewType, sha1Hex } from './project-files';
import { allow } from './remote-api';
import { oneOf, type Check } from './remote-checks';
import { isPlace } from './remote-drafts';
import { NOT_UTF8 } from './text-bytes';
import { changedAnswer, type SaveFailure } from './versioned-save';

const isVersion: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
allow('set-file-line-ends', [isPlace, oneOf('lf', 'crlf'), isVersion], { local: true });

/** What a save of a device writes too: a text, not too large to show (remote-files.ts, saveProjectFile). */
function isText(filePath: string): boolean {
  const stat = fs.statSync(filePath);
  return stat.isFile() && isViewableFile(filePath, stat) && ['text', 'html'].includes(previewType(filePath));
}

function convert(filePath: string, ends: LineEnds, version: string): { ok: true; version: string } | SaveFailure {
  if (!isText(filePath)) return { ok: false, error: 'This is not a text file' };
  const current = fs.readFileSync(filePath);
  if (sha1Hex(current) !== version) return changedAnswer(current);
  if (!isUtf8(current)) return { ok: false, error: NOT_UTF8 };
  const text = withLineEnds(current.toString('utf8'), ends);
  ownWrite([filePath], () => {
    // A file with other names (hard links) is written where it is, so they all stay it.
    if (fs.statSync(filePath).nlink > 1) fs.writeFileSync(filePath, text, 'utf8');
    else writeFileThrough(filePath, text);
  });
  return { ok: true, version: sha1Hex(Buffer.from(text, 'utf8')) };
}

interface LineEndsDeps {
  /** The path of a file the device may read; null for any other. */
  pathOf: (place: DraftPlace) => string | null;
  /** Opens the file off the main thread: what macOS asks first is answered there. */
  probe: (filePath: string) => Promise<void>;
}

/** The local method for createRemoteApi. */
export function createRemoteLineEnds({ pathOf, probe }: LineEndsDeps) {
  return {
    'set-file-line-ends': async (...[, place, ends, version]: [client: unknown, place: DraftPlace, ends: LineEnds, version: string]): Promise<{ ok: true; version: string } | SaveFailure> => {
      const filePath = pathOf(place);
      if (!filePath) return { ok: false, error: 'Not a file this device can read' };
      try {
        await probe(filePath);
        return convert(filePath, ends, version);
      } catch (err) {
        return { ok: false, error: messageOf(err) };
      }
    },
  };
}
