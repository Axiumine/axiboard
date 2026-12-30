// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The preview of a session's last AI message that shows when a session row is hovered
// (legacy projects-view.js: ensureSessionHoverPreview ... attachSessionHoverPreview).
// Last completed assistant turns are loaded lazily when an overview row is hovered. The
// event clock changes at the end of every turn, so it also makes a natural cache key without
// polling or rereading a transcript on mouse moves.
import { present } from '../../../common/present';
import { createElement as h, Fragment } from 'react';
import type { ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import { escapeHtml } from '../../ui/utils';
import type { HelpersEnv } from './env';
import type { PSession } from './types';
import { appendToPageBody } from '../../ui/overlay-target';

interface CachedTurn {
  eventTime: number;
  text: string;
  truncated?: boolean;
}

export interface HoverPreview {
  sessionIsBusy(sessionId: string): boolean;
  ensureSessionHoverPreview(): HTMLElement;
  positionSessionHoverPreview(row: Element): void;
  hideSessionHoverPreview(sessionId?: string | null): void;
  showSessionHoverPreview(row: HTMLElement, session: PSession): Promise<void>;
  attachSessionHoverPreview(row: HTMLElement, session: PSession): void;
  /** The pointer came onto a row (a React row's onMouseEnter; attachSessionHoverPreview's listener). */
  enterSessionRow(row: HTMLElement, session: PSession): void;
}

type PreviewEnv = Pick<HelpersEnv, 'sessionBusyState' | 'sidebarBridge' | 'renderJsonlText' | 'sessionEventTime'>;

/** What the preview shows: the message as HTML, and whether it is cut short. */
interface PreviewContent {
  html: string;
  clipped: boolean;
  more: boolean;
}

/** The preview's label, the message and the "continues" line (the box itself is the root's element). */
function PreviewParts({ html, clipped, more }: PreviewContent): ReactElement {
  return h(
    Fragment,
    null,
    h('div', { className: 'session-turn-preview-label' }, 'Last AI message'),
    // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- renderJsonlText sanitizes the message with DOMPurify; its fallbacks escape it
    h('div', { className: 'session-turn-preview-body' + (clipped ? ' clipped' : '') }, h('div', { className: 'session-turn-preview-text', dangerouslySetInnerHTML: { __html: html } })),
    h('div', { className: 'session-turn-preview-more', hidden: !more }, '… message continues'),
  );
}

/** What the preview keeps between the pointer's moves. */
interface PreviewBox {
  readonly env: PreviewEnv;
  readonly cache: Map<string, CachedTurn>; // sessionId -> { eventTime, text }
  el: HTMLElement | null;
  row: HTMLElement | null;
  timer: ReturnType<typeof setTimeout> | null;
  request: number;
  content: PreviewContent;
}

/** Shows `next` in the box before returning (it is measured right after). */
function paint(box: PreviewBox, el: HTMLElement, next: Partial<PreviewContent>): void {
  box.content = { ...box.content, ...next };
  mountIsland(el, h(PreviewParts, box.content), { sync: true });
}

/** The session's last message as the reader gives it, or null when it gives none. */
async function fetchTurn(sessionId: string, eventTime: number): Promise<CachedTurn | null> {
  let result: Awaited<ReturnType<typeof window.api.getSessionLastMessage>>;
  try {
    result = await window.api.getSessionLastMessage(sessionId);
  } catch {
    return null;
  }
  if (result?.error) return null;
  return { eventTime, text: result?.text || '', truncated: !!result?.truncated };
}

/** Keep the preview visually attached to the row instead of sending the eye across the page to a side-aligned tooltip. */
function placeBox(el: HTMLElement, row: Element): void {
  // The window the row is in: the main one, or the sidebar's own.
  const view = row.ownerDocument?.defaultView || window;
  const rowRect = row.getBoundingClientRect();
  const margin = 12;
  const gap = 5;
  const maxWidth = Math.min(620, view.innerWidth - margin * 2);
  const width = Math.min(maxWidth, Math.max(360, rowRect.width + 80));
  el.style.width = width + 'px';

  const left = Math.max(margin, Math.min(rowRect.left, view.innerWidth - width - margin));
  el.style.left = Math.round(left) + 'px';

  const height = el.offsetHeight;
  let top = rowRect.bottom + gap;
  if (top + height > view.innerHeight - margin) top = rowRect.top - height - gap;
  top = Math.max(margin, top);
  el.style.top = Math.round(top) + 'px';
}

/** Shows `turn` in the box by the row. */
function reveal(box: PreviewBox, preview: HoverPreview, row: HTMLElement, turn: CachedTurn): void {
  const el = preview.ensureSessionHoverPreview();
  if (box.env.sidebarBridge !== undefined) box.env.sidebarBridge?.bringTo(el, row);
  paint(box, el, { html: typeof box.env.renderJsonlText === 'function' ? box.env.renderJsonlText(turn.text) : escapeHtml(turn.text) });
  const textEl = present(el.querySelector<HTMLElement>('.session-turn-preview-text'), 'preview text');
  box.row = row;
  el.classList.add('visible');
  el.setAttribute('aria-hidden', 'false');
  // Two ways the preview can be short of the real message: the reader capped
  // the text, or it is taller than the box and CSS clipped it. Both used to
  // end mid-sentence with nothing to show for it. Measuring needs the box
  // laid out, so it happens after .visible.
  const clipped = textEl.scrollHeight > textEl.clientHeight + 1;
  paint(box, el, { clipped, more: clipped || !!turn.truncated });
  preview.positionSessionHoverPreview(row);
}

/** The box itself: made once, placed by its row, hidden. */
function boxMethods(box: PreviewBox, preview: () => HoverPreview) {
  return {
    ensureSessionHoverPreview(): HTMLElement {
      if (box.el) return box.el;
      const el = document.createElement('div');
      el.className = 'session-turn-preview';
      el.setAttribute('role', 'tooltip');
      el.setAttribute('aria-hidden', 'true');
      // The box goes with the row into the sidebar's window (sidebarBridge); what it holds is React.
      paint(box, el, {});
      appendToPageBody(el);
      box.el = el;
      return el;
    },

    positionSessionHoverPreview(row: Element): void {
      placeBox(preview().ensureSessionHoverPreview(), row);
    },

    hideSessionHoverPreview(sessionId: string | null = null): void {
      if (sessionId && box.row?.dataset.sessionId !== sessionId) return;
      if (box.timer) clearTimeout(box.timer);
      box.timer = null;
      box.row = null;
      box.request++;
      if (!box.el) return;
      box.el.classList.remove('visible');
      box.el.setAttribute('aria-hidden', 'true');
    },
  };
}

/** The pointer on a row: the wait, the read and what shows. */
function rowMethods(box: PreviewBox, preview: () => HoverPreview) {
  return {
    sessionIsBusy(sessionId: string): boolean {
      return box.env.sessionBusyState !== undefined && box.env.sessionBusyState.get(sessionId) === true;
    },

    async showSessionHoverPreview(row: HTMLElement, session: PSession): Promise<void> {
      const id = session.sessionId;
      if (preview().sessionIsBusy(id) || !row.matches(':hover')) return;

      const eventTime = box.env.sessionEventTime(session);
      let turn = box.cache.get(id);
      const request = ++box.request;
      if (!turn || turn.eventTime !== eventTime) {
        const read = await fetchTurn(id, eventTime);
        if (request !== box.request || !read) return;
        turn = read;
        box.cache.set(id, turn);
      }

      if (!turn.text || preview().sessionIsBusy(id) || !row.matches(':hover')) return;
      reveal(box, preview(), row, turn);
    },

    enterSessionRow(row: HTMLElement, session: PSession): void {
      preview().hideSessionHoverPreview();
      if (preview().sessionIsBusy(session.sessionId)) return;
      box.row = row;
      box.timer = setTimeout(() => {
        box.timer = null;
        void preview().showSessionHoverPreview(row, session);
      }, 350);
    },

    attachSessionHoverPreview(row: HTMLElement, session: PSession): void {
      row.addEventListener('mouseenter', () => preview().enterSessionRow(row, session));
      row.addEventListener('mouseleave', () => preview().hideSessionHoverPreview(session.sessionId));
    },
  };
}

export function createHoverPreview(env: PreviewEnv): HoverPreview {
  const box: PreviewBox = { env, cache: new Map(), el: null, row: null, timer: null, request: 0, content: { html: '', clipped: false, more: false } };
  const preview: HoverPreview = {
    ...boxMethods(box, () => preview),
    ...rowMethods(box, () => preview),
  };
  return preview;
}
