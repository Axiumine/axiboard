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
  return h(Fragment, null,
    h('div', { className: 'session-turn-preview-label' }, 'Last AI message'),
    h('div', { className: 'session-turn-preview-body' + (clipped ? ' clipped' : '') },
      h('div', { className: 'session-turn-preview-text', dangerouslySetInnerHTML: { __html: html } })),
    h('div', { className: 'session-turn-preview-more', hidden: !more }, '… message continues'));
}

export function createHoverPreview(env: PreviewEnv): HoverPreview {
  const cache = new Map<string, CachedTurn>(); // sessionId -> { eventTime, text }
  let previewEl: HTMLElement | null = null;
  let previewRow: HTMLElement | null = null;
  let previewTimer: ReturnType<typeof setTimeout> | null = null;
  let previewRequest = 0;
  let content: PreviewContent = { html: '', clipped: false, more: false };
  /** Shows `next` in the box before returning (it is measured right after). */
  const paint = (el: HTMLElement, next: Partial<PreviewContent>): void => {
    content = { ...content, ...next };
    mountIsland(el, h(PreviewParts, content), { sync: true });
  };

  const preview: HoverPreview = {
    sessionIsBusy(sessionId) {
      return env.sessionBusyState !== undefined && env.sessionBusyState.get(sessionId) === true;
    },

    ensureSessionHoverPreview() {
      if (previewEl) return previewEl;
      const el = document.createElement('div');
      el.className = 'session-turn-preview';
      el.setAttribute('role', 'tooltip');
      el.setAttribute('aria-hidden', 'true');
      // The box goes with the row into the sidebar's window (sidebarBridge); what it holds is React.
      paint(el, {});
      appendToPageBody(el);
      previewEl = el;
      return el;
    },

    positionSessionHoverPreview(row) {
      const el = preview.ensureSessionHoverPreview();
      // The window the row is in: the main one, or the sidebar's own.
      const view = row.ownerDocument?.defaultView || window;
      const rowRect = row.getBoundingClientRect();
      const margin = 12;
      const gap = 5;
      const maxWidth = Math.min(620, view.innerWidth - margin * 2);
      const width = Math.min(maxWidth, Math.max(360, rowRect.width + 80));
      el.style.width = width + 'px';

      // Keep the preview visually attached to the row instead of sending the eye
      // across the page to a side-aligned tooltip.
      const left = Math.max(margin, Math.min(rowRect.left, view.innerWidth - width - margin));
      el.style.left = Math.round(left) + 'px';

      const height = el.offsetHeight;
      let top = rowRect.bottom + gap;
      if (top + height > view.innerHeight - margin) top = rowRect.top - height - gap;
      top = Math.max(margin, top);
      el.style.top = Math.round(top) + 'px';
    },

    hideSessionHoverPreview(sessionId = null) {
      if (sessionId && previewRow?.dataset.sessionId !== sessionId) return;
      if (previewTimer) clearTimeout(previewTimer);
      previewTimer = null;
      previewRow = null;
      previewRequest++;
      if (!previewEl) return;
      previewEl.classList.remove('visible');
      previewEl.setAttribute('aria-hidden', 'true');
    },

    async showSessionHoverPreview(row, session) {
      const id = session.sessionId;
      if (preview.sessionIsBusy(id) || !row.matches(':hover')) return;

      const eventTime = env.sessionEventTime(session);
      let cached = cache.get(id);
      const request = ++previewRequest;
      if (!cached || cached.eventTime !== eventTime) {
        let result: Awaited<ReturnType<typeof window.api.getSessionLastMessage>>;
        try { result = await window.api.getSessionLastMessage(id); } catch { return; }
        if (request !== previewRequest) return;
        if (result?.error) return;
        cached = { eventTime, text: result?.text || '', truncated: !!result?.truncated };
        cache.set(id, cached);
      }

      if (!cached.text || preview.sessionIsBusy(id) || !row.matches(':hover')) return;
      const el = preview.ensureSessionHoverPreview();
      if (env.sidebarBridge !== undefined) env.sidebarBridge?.bringTo(el, row);
      paint(el, { html: typeof env.renderJsonlText === 'function' ? env.renderJsonlText(cached.text) : escapeHtml(cached.text) });
      const textEl = present(el.querySelector<HTMLElement>('.session-turn-preview-text'), 'preview text');
      previewRow = row;
      el.classList.add('visible');
      el.setAttribute('aria-hidden', 'false');
      // Two ways the preview can be short of the real message: the reader capped
      // the text, or it is taller than the box and CSS clipped it. Both used to
      // end mid-sentence with nothing to show for it. Measuring needs the box
      // laid out, so it happens after .visible.
      const clipped = textEl.scrollHeight > textEl.clientHeight + 1;
      paint(el, { clipped, more: clipped || !!cached.truncated });
      preview.positionSessionHoverPreview(row);
    },

    enterSessionRow(row, session) {
      preview.hideSessionHoverPreview();
      if (preview.sessionIsBusy(session.sessionId)) return;
      previewRow = row;
      previewTimer = setTimeout(() => {
        previewTimer = null;
        void preview.showSessionHoverPreview(row, session);
      }, 350);
    },

    attachSessionHoverPreview(row, session) {
      row.addEventListener('mouseenter', () => preview.enterSessionRow(row, session));
      row.addEventListener('mouseleave', () => preview.hideSessionHoverPreview(session.sessionId));
    },
  };
  return preview;
}
