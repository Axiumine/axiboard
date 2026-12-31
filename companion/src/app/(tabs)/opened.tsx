// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { FilesPage } from '@/components/files/FilesPage';
import { OpenedFiles } from '@/components/files/OpenedFiles';
import { ON_COMPUTER } from '@/shell/words';

/** On a phone, Files on its files; on a computer the list of the sidebar. */
export default function OpenedScreen() {
  return ON_COMPUTER ? <OpenedFiles /> : <FilesPage view="files" />;
}
