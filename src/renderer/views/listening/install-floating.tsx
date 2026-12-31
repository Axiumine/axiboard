// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of the dictation that every page with text fields has (islands/*.tsx).
import { mountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { DictationNotice } from './DictationNotice';
import { FloatingDictate } from './FloatingDictate';
import { watchFocus } from './focused-field';

export function installFloatingDictation(): void {
  watchFocus();
  for (const part of [<DictationNotice key="notice" />, <FloatingDictate key="float" />]) mountIsland(appendToPageBody(document.createElement('div')), part);
}
