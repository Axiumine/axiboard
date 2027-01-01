// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PDF drawn by pdf.js, a page under the other, each one only when it comes near the screen. No text layer and
// no annotations: links, forms and the document's scripts are not there at all. pdf.js runs without a worker
// (the page may not start one) and fetches nothing: fonts the file does not carry are the system's.

import './older-engines';

import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// @ts-ignore: the worker's build ships no types
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

import { documentPage } from './shell';

/** The widest a page is drawn, in device pixels: a phone's memory is not a computer's. */
const MAX_PIXELS = 2200;

async function draw(pdf: PDFDocumentProxy, holder: HTMLElement, number: number): Promise<void> {
  const page = await pdf.getPage(number);
  const width = page.getViewport({ scale: 1 }).width;
  // Half as sharp again as the screen, so a pinch still reads.
  const viewport = page.getViewport({ scale: Math.min(MAX_PIXELS, holder.clientWidth * (window.devicePixelRatio || 1) * 1.5) / width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Page ${number} of ${pdf.numPages}`);
  holder.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
  holder.replaceChildren(canvas);
  await page.render({ canvas, viewport }).promise;
}

async function show(data: Uint8Array): Promise<number> {
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
  GlobalWorkerOptions.workerSrc = 'inline';
  const pdf = await getDocument({ data, enableXfa: false, disableAutoFetch: true, disableStream: true, useSystemFonts: true }).promise;
  const pages = document.getElementById('pages')!;
  const first = await pdf.getPage(1);
  const { width, height } = first.getViewport({ scale: 1 });
  const near = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        const holder = target as HTMLElement;
        if (!isIntersecting) holder.replaceChildren();
        else if (!holder.firstChild) void draw(pdf, holder, Number(holder.dataset.page)).catch(() => (holder.textContent = 'This page could not be drawn.'));
      }
    },
    { rootMargin: '150% 0px' },
  );
  for (let number = 1; number <= pdf.numPages; number++) {
    const holder = document.createElement('section');
    holder.dataset.page = String(number);
    holder.style.aspectRatio = `${width} / ${height}`;
    pages.appendChild(holder);
    near.observe(holder);
  }
  return pdf.numPages;
}

documentPage(show, (error) => ((error as { name?: string })?.name === 'PasswordException' ? 'This PDF is protected by a password: open it on the computer.' : 'This PDF could not be shown. It may be damaged.'));
