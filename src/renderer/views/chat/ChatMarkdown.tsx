// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A message's markdown, drawn the way the message viewer does (renderJsonlText:
// marked, then DOMPurify through sanitizeMarkdownHtml). Links are handled here,
// by delegation on the one element: a file path opens in the editor, an
// `axiboard-ui://<id>` link opens the generative UI, anything else the browser.
// A code block has a head with its language and Copy (code-blocks.ts).
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { GENUI_ID_PATTERN } from '../../../../shared/src/chat/genui';
import { localLinkPath, looksLikePath } from '../../../../shared/src/chat/file-refs';
import { renderJsonlText } from '../transcript/text';
import { present } from '../../../common/present';
import { useFeatureSwitch } from '../../state/useFeatureSwitch';
import { openGenUiDialog } from '../genui/genui-dialog';
import { openFileRef } from './open-file';
import { usePathLinks } from './path-links';
import { elementOf } from '../../ui/event-target';
import { unescapeHtml, withCodeBlocks } from './code-blocks';
import type { Waits } from './code-blocks';
import { CopyButton } from './CopyButton';

const UI_SCHEME = 'axiboard-ui://';

/** Settings › Features › Syntax highlighting, for the messages under it. */
export const CodeColoursContext = createContext(false);

/** Reads the switch once for the whole conversation, not once a message. */
export function CodeColours({ children }: Readonly<{ children: ReactNode }>) {
  return <CodeColoursContext.Provider value={useFeatureSwitch('chatSyntaxHighlighting')}>{children}</CodeColoursContext.Provider>;
}

/**
 * The sanitized HTML with three additions: `code` that names a file gets
 * `chat-path` and `data-path` (a file named in the running text too, once
 * path-links.ts has found it), a bare `axiboard-ui://<id>` becomes a link, and
 * a code block gets its head and colours. All only touch text the sanitizer
 * already cleaned, and add only fixed markup and escaped text.
 */
export function chatHtml(text: string, colours = false, waits?: Waits): string {
  const html = renderJsonlText(text, true);
  const marked = html
    // eslint-disable-next-line security/detect-unsafe-regex -- linear: the blanks can only be followed by "<code>", and the code holds no "<"
    .replace(/(<pre>\s*)?<code>([^<]*)<\/code>/g, (whole, pre: string | undefined, inner: string) => {
      if (pre) return whole;
      const path = unescapeHtml(inner).trim();
      return looksLikePath(path) ? `<code class="chat-path" data-path="${inner.trim()}">${inner}</code>` : whole;
    })
    // eslint-disable-next-line security/detect-non-literal-regexp -- made of a constant of this program
    .replace(new RegExp(`(?<![">/\\w:])${GENUI_ID_PATTERN}(?![A-Za-z0-9])`, 'g'), (whole) => `<a href="${whole}">${whole}</a>`);
  return withCodeBlocks(marked, colours, waits);
}

/** A link of a message: a generative UI opens in its dialog, a web or mail address outside, a path in the editor. */
function openLink(href: string, at: MouseEvent<HTMLElement>, sessionId: string | null): void {
  if (href.startsWith(UI_SCHEME)) {
    // eslint-disable-next-line security/detect-non-literal-regexp -- a constant of this program
    const id = new RegExp(GENUI_ID_PATTERN).exec(href)?.[1];
    if (id) openGenUiDialog({ id, sessionId });
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, a list of fixed names, with nothing repeated
  } else if (/^(?:https?:|mailto:)/i.test(href)) {
    void window.api.openExternal(href);
  } else if (sessionId) {
    const path = localLinkPath(href);
    if (path) void openFileRef(sessionId, path, { x: at.clientX, y: at.clientY });
  }
}

/** What a click on the rendered markdown does; `sessionId` is the session whose folder resolves a path. */
export function onMarkdownClick(event: MouseEvent<HTMLElement>, sessionId: string | null): void {
  const target = elementOf(event.target);
  const link = target?.closest('a');
  if (link) {
    event.preventDefault();
    openLink(link.getAttribute('href') || '', event, sessionId);
    return;
  }
  const named = target?.closest('.chat-path');
  const path = named?.getAttribute('data-path');
  if (path && sessionId) void openFileRef(sessionId, path, { x: event.clientX, y: event.clientY });
}

interface CopySlot {
  host: Element;
  code: string;
}

const NO_SLOTS: CopySlot[] = [];

/** Where each code block of `root` takes its Copy, with the text it copies: the block's alone. */
function copySlots(root: Element): CopySlot[] {
  const slots = Array.from(root.querySelectorAll('.chat-code-copy')).flatMap((host) => {
    const code = host.closest('.chat-code')?.querySelector('pre code');
    return code ? [{ host, code: code.textContent.replace(/\n$/, '') }] : [];
  });
  return slots.length ? slots : NO_SLOTS;
}

/** The message's HTML, made again when a language its code waited for has loaded. */
function useMarkup(text: string, colours: boolean) {
  const [arrived, setArrived] = useState(0);
  // The same object until something changes: React writes innerHTML again for a new one, which would drop a selection.
  const made = useMemo(() => {
    const loads: Promise<boolean>[] = [];
    return { markup: { __html: chatHtml(text, colours, (load) => loads.push(load)) }, loads, round: arrived };
  }, [text, colours, arrived]);
  useEffect(() => {
    if (!made.loads.length) return undefined;
    let drawn = true;
    void Promise.all(made.loads).then((loaded) => {
      if (drawn && loaded.includes(true)) setArrived(made.round + 1);
    });
    return () => {
      drawn = false;
    };
  }, [made]);
  return made.markup;
}

export const ChatMarkdown = memo(function ChatMarkdown({ text, sessionId, small = false }: { text: string; sessionId: string | null; small?: boolean }) {
  const colours = useContext(CodeColoursContext);
  const made = useMarkup(text, colours);
  const html = usePathLinks(made.__html, sessionId);
  // The same object until the HTML changes (see useMarkup).
  const markup = useMemo(() => ({ __html: html }), [html]);
  const root = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(NO_SLOTS);
  useLayoutEffect(() => {
    setSlots(copySlots(present(root.current, 'the message')));
  }, [markup]);
  return (
    <>
      <div ref={root} className={'jsonl-text chat-markdown' + (small ? ' chat-markdown-small' : '')} onClick={(event) => onMarkdownClick(event, sessionId)} dangerouslySetInnerHTML={markup} />
      {slots.map(({ host, code }, i) => createPortal(<CopyButton text={code} label="Copy code" />, host, String(i)))}
    </>
  );
});
