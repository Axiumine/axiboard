// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PowerPoint presentation, its slides one under the other, drawn by the renderer the desktop's preview uses
// (src/renderer/pptx-preview): the same limits on the zip, and no pdf.js for the pictures inside.

import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from '@aiden0z/pptx-renderer/browser';

import { documentPage } from './shell';

async function show(bytes: Uint8Array): Promise<number> {
  const scroll = document.getElementById('scroll')!;
  const viewer = new PptxViewer(document.getElementById('slides')!, { scrollContainer: scroll, zipLimits: RECOMMENDED_ZIP_LIMITS, lazySlides: true, lazyMedia: true, pdfjs: false });
  await viewer.open(bytes.buffer as ArrayBuffer, { listOptions: { windowed: true, initialSlides: 2, batchSize: 2, showSlideLabels: true } });
  if (!viewer.slideCount) throw new Error('No slides');
  return viewer.slideCount;
}

documentPage(show, () => 'This presentation could not be shown. It may be damaged, password protected, or too large.');
