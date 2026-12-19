// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Markdown the agents wrote, shown sanitized: a link opens in the browser and nothing navigates the app's window.
import { useMemo } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import { pageMarked } from '../../app/page-vendors';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';

/** A link in the text opens in the browser; nothing navigates the app's window. */
function onLinkClick(event: MouseEvent<HTMLElement>): void {
  const link = (event.target as Element).closest('a');
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute('href') ?? '';
  if (/^(?:https?:|mailto:)/i.test(href)) void window.api.openExternal(href);
}

export function Markdown({ text, className = 'fx-file-markdown' }: Readonly<{ text: string; className?: string }>): ReactElement {
  const html = useMemo(() => {
    const marked = pageMarked() as { parse(source: string): string } | null;
    return marked ? sanitizeMarkdownHtml(marked.parse(text)) : null;
  }, [text]);
  if (html === null) return <pre className="fx-file-text">{text}</pre>;
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- sanitized by sanitizeMarkdownHtml (DOMPurify)
  return <article className={`${className} markdown-body`} onClick={onLinkClick} dangerouslySetInnerHTML={{ __html: html }} />;
}
