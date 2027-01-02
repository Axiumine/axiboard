// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PDF or a PowerPoint presentation as its text, page by page or slide by slide: the desktop draws them, a terminal
// says what they say. A document it cannot read shows what it is instead.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { messageOf } from '../../../ui/hooks';
import { PlainWords } from '../../../ui/long-text';
import { MarkdownText } from '../../../ui/markdown-text';
import { Picture } from '../../../ui/picture';
import { plainText } from '../../../ui/plain-text';
import { Message } from '../../../ui/state';
import { useTheme } from '../../../ui/theme';
import { readDeck, type Deck, type Slide } from './deck';
import { Pages } from './pages-view';
import { readPdf, type Pdf } from './pdf';

interface DocumentPreviewProps {
  readonly kind: 'pdf' | 'pptx';
  readonly base64: string;
  readonly focused: boolean;
  /** What stands for a document that cannot be read, told why. */
  readonly fallback: (reason: string) => ReactNode;
}

type Opened = { readonly pdf: Pdf } | { readonly deck: Deck } | { readonly error: string };

const PICTURE_ROWS = 10;

function open(kind: DocumentPreviewProps['kind'], base64: string): Opened {
  try {
    const bytes = Buffer.from(base64, 'base64');
    return kind === 'pdf' ? { pdf: readPdf(bytes) } : { deck: readDeck(bytes) };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

const NO_TEXT = 'This page has no text the terminal can read: it may be a scan or a picture.';

function PdfPage({ pdf, page }: Readonly<{ pdf: Pdf; page: number }>): ReactNode {
  const theme = useTheme();
  // Read once for a page, not at each draw.
  const { text, cut } = useMemo(() => pdf.read(page), [pdf, page]);
  const words = plainText(text);
  return (
    <>
      {cut ? <Message text="Not all of this page is shown: it unpacks to too much." tone="warning" /> : null}
      {words ? <PlainWords text={words} color={theme.text} /> : null}
      {words || cut ? null : <Message text={NO_TEXT} />}
    </>
  );
}

function SlidePage({ slide, more }: Readonly<{ slide: Slide; more: string | null }>): ReactNode {
  return (
    <>
      {more ? <Message text={more} tone="warning" /> : null}
      {slide.leftOut.map((word) => (
        <Message key={word} text={word} tone="warning" />
      ))}
      {slide.title ? <Message text={plainText(slide.title)} tone="accent" /> : null}
      <MarkdownText content={plainText(slide.markdown)} focused={false} inline />
      {slide.pictures.map((picture, at) => (
        <box key={at} height={PICTURE_ROWS} flexShrink={0} flexDirection="column">
          <Picture base64={picture} name={`Picture ${at + 1}`} />
        </box>
      ))}
      {slide.notes ? <Message text="Notes" tone="accent" /> : null}
      {slide.notes ? <MarkdownText content={plainText(slide.notes)} focused={false} inline /> : null}
    </>
  );
}

export function DocumentPreview({ kind, base64, focused, fallback }: DocumentPreviewProps): ReactNode {
  const [opened, setOpened] = useState<Opened>();
  // After a frame: the screen says that it reads before it does.
  useEffect(() => {
    const timer = setTimeout(() => setOpened(open(kind, base64)), 0);
    return () => clearTimeout(timer);
  }, [kind, base64]);
  if (!opened) return <Message text="Reading the document…" />;
  if ('error' in opened) return fallback(opened.error);
  if ('pdf' in opened) {
    return (
      <Pages count={opened.pdf.pages} unit="Page" focused={focused}>
        {(page) => <PdfPage pdf={opened.pdf} page={page} />}
      </Pages>
    );
  }
  const { slides, more } = opened.deck;
  return (
    <Pages count={slides.length} unit="Slide" focused={focused}>
      {(page) => slides.slice(page, page + 1).map((slide) => <SlidePage key={page} slide={slide} more={more} />)}
    </Pages>
  );
}
