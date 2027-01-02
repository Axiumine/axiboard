// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// MarkdownView.tsx — a Markdown document on the board: to read, its boxes to tick, its links to follow. Double click writes
// in it (board/views/EditorFrame.tsx). While Files holds unsaved text of it, that is what the card shows and ticks.
import { useEffect, useMemo, useState, type MouseEvent, type ReactElement } from 'react';
import { headingSlugs } from '../../../../../../shared/src/markdown-links';
import { tasksIn, withTask } from '../../../../../../shared/src/workboard/tasks';
import type { MarkdownRead } from '../../../../../../shared/src/workboard/widgets/requests';
import type { Draft } from '../../host';
import type { WidgetViewProps } from '../view';
import { renderMarkdown } from './render';

type Found = Extract<MarkdownRead, { text: string }>;

interface Held {
  media: (href: string) => string;
  draft: Draft | null;
}

/** The unsaved text there is, and where the pictures are; asked again when the file is read again. */
function useHeld({ host, projectId, target, value }: WidgetViewProps): [Held | null, () => void] {
  const [held, setHeld] = useState<Held | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let isOld = false;
    if (target) {
      void Promise.all([host.media(projectId, target), host.draft(projectId, target)]).then(([media, draft]) => {
        if (!isOld) setHeld({ media, draft });
      });
    }
    return () => {
      isOld = true;
    };
  }, [host, projectId, target, value, round]);
  return [held, () => setRound((now) => now + 1)];
}

/** Ticks or clears one box: in the draft while there is one, else in the file, over the version read. */
async function tick({ act, reload }: WidgetViewProps, { text, version }: Found, draft: Draft | null, { at, isDone }: { at: number; isDone: boolean }): Promise<void> {
  const shown = draft?.content ?? text;
  const of = tasksIn(shown).length;
  if (draft) {
    const ticked = withTask(shown, { at, of, isDone });
    if (ticked !== null) draft.write(ticked);
  } else await act({ tick: { at, of, isDone }, version });
  reload();
}

function toAnchor(card: Element, anchor: string): void {
  const headings = [...card.querySelectorAll('h1, h2, h3, h4, h5, h6')];
  const slugs = headingSlugs(headings.map((heading) => heading.textContent));
  headings[slugs.indexOf(anchor.toLowerCase())]?.scrollIntoView({ block: 'nearest' });
}

function follow(props: WidgetViewProps, card: Element, link: Element): void {
  const href = link.getAttribute('href') ?? '';
  if (href.startsWith('#')) toAnchor(card, href.slice(1));
  else if (props.target) void props.host.followLink(props.projectId, props.target, href);
}

export function MarkdownView(props: Readonly<WidgetViewProps>): ReactElement | null {
  const read = props.value as Found;
  const [held, refresh] = useHeld(props);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  const text = held?.draft?.content ?? read.text;
  const html = useMemo(() => (held ? renderMarkdown(text, { media: held.media, loaded }) : ''), [text, held, loaded]);
  if (!held) return null;
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const pressed = event.target as Element;
    const link = pressed.closest('a[href]');
    const address = pressed.closest('[data-load]')?.getAttribute('data-load');
    const box = pressed.closest('[data-tick]');
    if (link) {
      event.preventDefault();
      follow(props, event.currentTarget, link);
    } else if (address) setLoaded(new Set([...loaded, address]));
    else if (box) void tick(props, read, held.draft, { at: Number(box.getAttribute('data-tick')), isDone: box.getAttribute('aria-checked') !== 'true' }).then(refresh);
  };
  return (
    // The buttons and links inside are reached by the keyboard by themselves.
    // Long text scrolls only in a card that is chosen: else the wheel moves the board.
    <div className="wb-markdown markdown-preview" role="presentation" data-scrolls={props.isSelected ? '' : undefined} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
  );
}
