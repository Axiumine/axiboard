// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of annotations.html: a drawing, out of the page's own address.
import { readDrawing } from '../../../common/screen-drawing';
import { mountIsland } from '../../app/mount';
import { Annotations } from './Annotations';

export function installAnnotations(): void {
  const root = document.getElementById('annotations');
  if (root) mountIsland(root, <Annotations drawing={readDrawing(window.location.hash)} />, { sync: true });
}
