// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { File } from './file-system';

// expo-sharing on a computer: there is no share sheet that takes a file on
// every system, so a file goes where the user saves it.

export const isAvailableAsync = async (): Promise<boolean> => true;

export async function shareAsync(uri: string, _options?: object): Promise<void> {
  await new File(uri).saveAs();
}
