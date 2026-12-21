// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message's markdown, drawn the way the message viewer does (renderJsonlText:
// marked, then DOMPurify through sanitizeMarkdownHtml). Links are handled here,
// by delegation on the one element: a file path opens in the editor, an
// `axiboard-ui://<id>` link opens the generative UI, anything else the browser.
import { memo, useMemo } from 'react';
import type { MouseEvent } from 'react';
import { GENUI_ID_PATTERN } from '../../../../shared/src/chat/genui';
import { localLinkPath, looksLikePath } from '../../../../shared/src/chat/file-refs';
import { renderJsonlText } from '../transcript/text';
import { openGenUiDialog } from '../genui/genui-dialog';
import { openFileRef } from './open-file';
import { elementOf } from '../../ui/event-target';

const UI_SCHEME = 'axiboard-ui://';

const unescapeHtml = (text: string) => text
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/**
 * The sanitized HTML with two additions: `code` that names a file gets
 * `chat-path` and `data-path`, and a bare `axiboard-ui://<id>` becomes a link.
 * Both only touch text the sanitizer already cleaned, and add only a class and
 * a value made of path characters.
 */
export function chatHtml(text: string): string {
  const html = renderJsonlText(text);
  return html
    .replace(/(<pre>\s*)?<code>([^<]*)<\/code>/g, (whole, pre: string | undefined, inner: string) => {
      if (pre) return whole;
      const path = unescapeHtml(inner).trim();
      return looksLikePath(path) ? `<code class="chat-path" data-path="${inner.trim()}">${inner}</code>` : whole;
    })
    .replace(new RegExp(`(?<![">/\\w:])${GENUI_ID_PATTERN}(?![A-Za-z0-9])`, 'g'), (whole) => `<a href="${whole}">${whole}</a>`);
}

/** What a click on the rendered markdown does; `sessionId` is the session whose folder resolves a path. */
export function onMarkdownClick(event: MouseEvent<HTMLElement>, sessionId: string | null): void {
  const target = elementOf(event.target);
  const link = target?.closest?.('a');
  if (link) {
    event.preventDefault();
    const href = link.getAttribute('href') || '';
    if (href.startsWith(UI_SCHEME)) {
      const id = new RegExp(GENUI_ID_PATTERN).exec(href)?.[1];
      if (id) openGenUiDialog({ id, sessionId });
    } else if (/^(?:https?:|mailto:)/i.test(href)) {
      void window.api.openExternal(href);
    } else if (sessionId) {
      const path = localLinkPath(href);
      if (path) void openFileRef(sessionId, path, { x: event.clientX, y: event.clientY });
    }
    return;
  }
  const code = target?.closest?.('code.chat-path');
  const path = code?.getAttribute('data-path');
  if (path && sessionId) void openFileRef(sessionId, path, { x: event.clientX, y: event.clientY });
}

export const ChatMarkdown = memo(function ChatMarkdown({ text, sessionId, small = false }: { text: string; sessionId: string | null; small?: boolean }) {
  const html = useMemo(() => chatHtml(text), [text]);
  return (
    <div
      className={'jsonl-text chat-markdown' + (small ? ' chat-markdown-small' : '')}
      onClick={(event) => onMarkdownClick(event, sessionId)}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
