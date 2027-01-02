// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Sheet } from '@/components/Sheet';
import { fileOptions, type FileActions, type FileOfRecord } from '@/git/file-options';

/** The menu of a file of a commit or of a comparison; none is open without `of`. */
export function RecordFileMenu({ of, onClose, ...actions }: { of: FileOfRecord | null; onClose: () => void } & FileActions) {
  return <Sheet visible={!!of} title={of?.file.path} options={of ? fileOptions(of, actions) : []} onClose={onClose} />;
}
