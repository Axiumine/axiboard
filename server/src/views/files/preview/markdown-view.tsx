// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Markdown document drawn, as the desktop's preview has it: its links are followed with "l" (a section scrolls to, a
// file opens here, an address of the web is copied), and the pictures that stand on a line of their own are drawn.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { parseMarkdownLink } from '@axiboard/shared/markdown-links';
import { useProgramCopy } from '../../../ui/clipboard';
import type { ViewTarget } from '../../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../../ui/hooks';
import { AsWritten, MarkdownText, tooMuchForMarkdown } from '../../../ui/markdown-text';
import { Picture } from '../../../ui/picture';
import { plainText } from '../../../ui/plain-text';
import { Scroll } from '../../../ui/scroll';
import { Message, State } from '../../../ui/state';
import { openDocument } from '../document';
import { readMarkdown, type MarkdownDoc, type Part } from './markdown-doc';
import type { DocLink } from './markdown-links';
import { placeOf, resolveLink } from './open-link';

interface MarkdownPreviewProps {
  readonly source: string;
  /** The document's own path, which its links are read from. */
  readonly path: string;
  readonly about: ViewTarget;
  readonly focused: boolean;
}

/** The rows a picture of the document takes. */
const PICTURE_ROWS = 12;
/** The pictures of a document drawn at most: each is read and held on its own, up to 8 MB of it. */
const MOST_PICTURES = 20;

/** The pictures of the computer after those, by the id of their part. */
function leftOut(parts: readonly Part[]): ReadonlySet<string> {
  const local = parts.filter((part) => part.kind === 'picture' && parseMarkdownLink(part.href).kind === 'file');
  return new Set(local.slice(MOST_PICTURES).map(({ id }) => id));
}

async function pictureOf(link: Parameters<typeof resolveLink>[0], href: string, from: string): Promise<string> {
  const found = await resolveLink(link, href, from);
  const opened = found ? await openDocument(link, { filePath: found.filePath, anyPath: true }) : null;
  if (opened?.kind !== 'refused' || opened.picture === undefined) throw new Error(`There is no picture at ${href}.`);
  return opened.picture;
}

function LocalPicture({ href, name, from }: Readonly<{ href: string; name: string; from: string }>): ReactNode {
  const loaded = useLoaded(`picture:${from}\n${href}`, (link) => pictureOf(link, href, from));
  return (
    <box height={PICTURE_ROWS} flexShrink={0} flexDirection="column">
      <State of={loaded}>{(bytes) => <Picture base64={bytes} name={name} />}</State>
    </box>
  );
}

function PartView({ part, path, left }: Readonly<{ part: Part; path: string; left: boolean }>): ReactNode {
  if (part.kind === 'text') return <MarkdownText content={part.source} focused={false} inline />;
  const name = plainText(part.alt || part.href);
  const to = parseMarkdownLink(part.href);
  // A picture of the web is not fetched.
  if (to.kind !== 'file') return <Message text={`Picture: ${name} (not loaded)`} />;
  return left ? <Message text={`Picture: ${name} (not drawn: only the first ${MOST_PICTURES} of a document are)`} /> : <LocalPicture href={to.path} name={name} from={path} />;
}

const choiceOf = (link: DocLink, at: number) => ({ id: String(at), title: plainText(`${link.picture ? 'Picture: ' : ''}${link.text || link.href}`), detail: plainText(link.href) });

/** What the links of the document do. */
function useFollow({ path, about }: MarkdownPreviewProps, doc: MarkdownDoc, box: RefObject<ScrollBoxRenderable | null>) {
  const { link, dialogs, navigation } = useShell();
  const copy = useProgramCopy();
  const section = (anchor: string): void => {
    const part = doc.anchors.get(anchor) ?? doc.anchors.get(anchor.toLowerCase());
    if (part === undefined) dialogs.notice(`There is no section "${plainText(anchor)}" here.`, 'error');
    else box.current?.scrollChildIntoView(part, { align: 'start' });
  };
  const file = async (href: string, anchor: string): Promise<void> => {
    const found = await resolveLink(link, href, path);
    const place = found ? placeOf(found, about, anchor) : null;
    if (place) navigation.open(place.viewId, place.target);
    else dialogs.notice(found ? `${plainText(found.filePath)} is a folder.` : `There is no file at ${plainText(href)}.`, 'error');
  };
  const follow = (href: string): void => {
    const to = parseMarkdownLink(href);
    if (to.kind === 'anchor') section(to.anchor);
    if (to.kind === 'file') file(to.path, to.anchor).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
    if (to.kind !== 'external') return;
    copy(to.url);
    dialogs.notice(`${plainText(to.url)}\nSent to the clipboard of your terminal.`);
  };
  const pick = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Links', choices: doc.links.map(choiceOf) });
    const chosen = picked === null ? undefined : doc.links[Number(picked)];
    if (chosen) follow(chosen.href);
  };
  return { section, pick: () => void pick() };
}

/** A document too long to be drawn: all of its source. */
function LongPreview({ source, focused }: Readonly<{ source: string; focused: boolean }>): ReactNode {
  return (
    <Scroll focused={focused} wrap>
      <AsWritten text={source} />
    </Scroll>
  );
}

function DrawnPreview(props: Readonly<MarkdownPreviewProps>): ReactNode {
  const { source, path, about, focused } = props;
  const doc = useMemo(() => readMarkdown(source), [source]);
  const left = useMemo(() => leftOut(doc.parts), [doc]);
  const box = useRef<ScrollBoxRenderable>(null);
  const { section, pick } = useFollow(props, doc, box);
  const anchor = about.focusOn?.['anchor'] ?? '';
  // Once for the anchor it was opened with.
  const latest = useRef(section);
  latest.current = section;
  useEffect(() => {
    if (anchor) latest.current(anchor);
  }, [anchor]);
  useKeys(focused, doc.links.length ? [{ key: 'l', label: 'links', run: pick }] : []);
  return (
    <Scroll focused={focused} box={box} wrap>
      <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
        {doc.parts.map((part) => (
          <box key={part.id} id={part.id} flexDirection="column" flexShrink={0}>
            <PartView part={part} path={path} left={left.has(part.id)} />
          </box>
        ))}
      </box>
    </Scroll>
  );
}

export function MarkdownPreview(props: Readonly<MarkdownPreviewProps>): ReactNode {
  const { source, focused } = props;
  // A file's control characters are not drawn.
  const plain = useMemo(() => plainText(source), [source]);
  // Judged whole: each of its parts is drawn.
  return tooMuchForMarkdown(plain) ? <LongPreview source={plain} focused={focused} /> : <DrawnPreview {...props} source={plain} />;
}
