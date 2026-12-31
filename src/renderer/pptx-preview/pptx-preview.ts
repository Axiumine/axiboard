// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from '@aiden0z/pptx-renderer/browser';
import { present } from '../../common/present';
import { elementOf } from '../ui/event-target';

// This page runs in an opaque sandbox, without the app's preload or file access.
// Only the selected deck's bytes are transferred in by ViewerPanel.
// It is built as a classic script (esbuild --format=iife): pptx-preview.html loads it.
const controls = present(document.querySelector('nav'), 'controls');
const status = present(document.getElementById('status'), '#status');
const scroll = present(document.getElementById('scroll'), '#scroll');
const slides = present(document.getElementById('slides'), '#slides');
const slideInput = present(document.querySelector<HTMLInputElement>('#slide'), '#slide');
const count = present(document.getElementById('count'), '#count');
const previous = present(document.querySelector<HTMLButtonElement>('#previous'), '#previous');
const next = present(document.querySelector<HTMLButtonElement>('#next'), '#next');
const zoom = present(document.querySelector<HTMLSelectElement>('#zoom'), '#zoom');
const abort = new AbortController();
let viewer: PptxViewer | undefined;
let loaded = false;
let busy = false;

function updateControls(): void {
  const index = viewer?.currentSlideIndex || 0;
  const total = viewer?.slideCount || 0;
  slideInput.value = String(index + 1);
  slideInput.max = String(total);
  count.textContent = `of ${total}`;
  previous.disabled = busy || index === 0;
  next.disabled = busy || index >= total - 1;
  slideInput.disabled = zoom.disabled = busy;
}

function showError(message: string): void {
  status.textContent = message;
  status.className = 'error';
  status.hidden = false;
}

async function navigate(index: number): Promise<void> {
  if (!loaded || busy || !Number.isInteger(index)) {
    updateControls();
    return;
  }
  busy = true;
  updateControls();
  try {
    const deck = present(viewer, 'deck');
    await deck.goToSlide(Math.max(0, Math.min(index, deck.slideCount - 1)), { behavior: 'instant', block: 'start' });
  } catch {
    showError('This slide could not be displayed.');
  } finally {
    busy = false;
    updateControls();
  }
}

previous.addEventListener('click', () => {
  void navigate(present(viewer, 'deck').currentSlideIndex - 1);
});
next.addEventListener('click', () => {
  void navigate(present(viewer, 'deck').currentSlideIndex + 1);
});
slideInput.addEventListener('change', () => {
  void navigate(slideInput.valueAsNumber - 1);
});

async function applyZoom(): Promise<void> {
  if (!loaded || busy) return;
  busy = true;
  updateControls();
  try {
    const deck = present(viewer, 'deck');
    const index = deck.currentSlideIndex;
    await deck.setZoom(Number(zoom.value));
    await deck.goToSlide(index, { behavior: 'instant', block: 'start' });
  } catch {
    showError('The zoom could not be changed.');
  } finally {
    busy = false;
    updateControls();
  }
}
zoom.addEventListener('change', () => {
  void applyZoom();
});

/** The slide a key goes to; null for a key that goes nowhere. */
function slideOfKey(key: string, deck: PptxViewer): number | null {
  if (key === 'ArrowRight') return deck.currentSlideIndex + 1;
  if (key === 'ArrowLeft') return deck.currentSlideIndex - 1;
  if (key === 'Home') return 0;
  return key === 'End' ? deck.slideCount - 1 : null;
}
scroll.addEventListener('keydown', (event) => {
  if (!loaded || event.target !== scroll || event.altKey || event.ctrlKey || event.metaKey) return;
  const index = slideOfKey(event.key, present(viewer, 'deck'));
  if (index !== null) {
    event.preventDefault();
    void navigate(index);
  }
});

interface PptxMessage {
  type?: string;
  buffer?: unknown;
}
interface ThemeMessage {
  type?: string;
  vars?: unknown;
}

/** The presentation cannot be shown: close its viewer and say so (unless the page is closing). */
function previewFailed(): void {
  if (abort.signal.aborted) return;
  viewer?.destroy();
  controls.hidden = true;
  showError('This presentation could not be previewed. It may be damaged, password protected, or exceed preview limits.');
}

async function openPresentation(event: MessageEvent<PptxMessage | null>): Promise<void> {
  if (event.source !== parent || event.data?.type !== 'axiboard-pptx') return;
  window.removeEventListener('message', receivePresentation);
  try {
    const buffer = event.data.buffer;
    if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength || buffer.byteLength > 32 * 1024 * 1024) {
      previewFailed();
      return;
    }
    const deck = new PptxViewer(slides, {
      scrollContainer: scroll,
      zipLimits: RECOMMENDED_ZIP_LIMITS,
      lazySlides: true,
      lazyMedia: true,
      pdfjs: false,
      onSlideChange: updateControls,
      onSlideError: (index: number) => showError(`Slide ${index + 1} could not be displayed. Other slides are still available.`),
    });
    viewer = deck;
    await deck.open(buffer, {
      signal: abort.signal,
      listOptions: { windowed: true, initialSlides: 2, batchSize: 2, showSlideLabels: true },
    });
    if (!deck.slideCount) {
      previewFailed();
      return;
    }
    loaded = true;
    // Keep partial-slide errors visible after opening.
    if (status.className !== 'error') status.hidden = true;
    controls.hidden = false;
    updateControls();
  } catch {
    previewFailed();
  }
}

function receivePresentation(event: MessageEvent<PptxMessage | null>): void {
  void openPresentation(event);
}

// The app theme: the app sends the theme's values of the sheets' variables
// ('' for its own look, src/renderer/theme/app-theme.ts), set here over
// palette.css. The slides keep their own.
const themeStyle = document.createElement('style');
// eslint-disable-next-line sonarjs/post-message -- only the parent's window is heard (event.source); its pages are file:// ones, with no origin to compare
window.addEventListener('message', (event: MessageEvent<ThemeMessage | null>) => {
  if (event.source !== parent || event.data?.type !== 'axiboard-theme' || typeof event.data.vars !== 'string') return;
  themeStyle.textContent = event.data.vars && `:root {\n${event.data.vars}\n}\n#slides [data-slide-index] { color-scheme: light; color: black; }`;
  if (!themeStyle.isConnected) document.head.appendChild(themeStyle);
});

// Deck hyperlinks must not navigate this frame away from the preview.
document.addEventListener(
  'click',
  (event) => {
    if (elementOf(event.target)?.closest('a')) event.preventDefault();
  },
  true,
);
// eslint-disable-next-line sonarjs/post-message -- openPresentation hears the parent's window alone (event.source): a file:// page has no origin to compare
window.addEventListener('message', receivePresentation);
window.addEventListener(
  'pagehide',
  () => {
    abort.abort();
    viewer?.destroy();
  },
  { once: true },
);
