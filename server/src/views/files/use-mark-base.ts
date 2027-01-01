// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor's change marks are measured from, as the desktop's viewer has it: the last save; before one, git's
// staged copy of the file, else the text as it was opened. A file not made yet has none. The staged copy is read again
// each time the editor takes the keyboard, as it may have been staged or committed meanwhile.
import { useEffect, useState } from 'react';
import { useShell } from '../../ui/hooks';
import { withLf } from '../../ui/line-endings';
import { isRecord } from '../../ui/record';
import { measurable } from './change-marks';
import { refPath, type FileRef } from './document';
import type { Text } from './use-disk';

export function useMarkBase({ file, focused }: { readonly file: FileRef; readonly focused: boolean }, opened: Text, lastSave: string | null): string | null {
  const { link } = useShell();
  const [staged, setStaged] = useState<string | null>(null);
  const filePath = refPath(file);
  const asOpened = opened.missing ? null : opened.content;
  useEffect(() => {
    if (asOpened === null) return undefined;
    let left = false;
    const take = (base: string): void => {
      if (!left) setStaged(withLf(base));
    };
    link.computer('get-file-change-base', filePath).then(
      (answer) => take(isRecord(answer) && typeof answer['base'] === 'string' ? measurable(answer['base'], asOpened) : asOpened),
      // No staged copy to be had: the text as opened.
      () => take(asOpened),
    );
    return () => {
      left = true;
    };
  }, [link, filePath, asOpened, focused]);
  return lastSave === null ? staged : withLf(lastSave);
}
