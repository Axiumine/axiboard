// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a description or a comment, and reading one. Only what the desktop loads is read: http and https
// addresses, those of GitHub's own rendering of the text (which sends another site's pictures through GitHub), and for
// GitLab those of the Markdown, an upload of the project made whole. With no cookie and no login, as a terminal has none.
import { wholeUploads } from '@axiboard/shared/issues-model';
import { MOST_PICTURE_BYTES } from '../../ui/picture';

export interface PictureRef {
  readonly url: string;
  /** What the text says of it, '' for nothing. */
  readonly alt: string;
}

/** How long one picture may take to arrive. */
const MOST_WAIT_MS = 30_000;

const TOO_LARGE = 'The picture is too large to draw.';

const WEB = /^https?:\/\//i;

const decoded = (text: string): string => text.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

/** The value of an attribute of a tag, '' when it has none. */
function attribute(tag: string, name: 'src' | 'alt'): string {
  const [, rest = ''] = tag.split(` ${name}="`, 2);
  return decoded(rest.slice(0, rest.indexOf('"')));
}

const tagsOf = (html: string): string[] =>
  html
    .split('<img')
    .slice(1)
    .map((rest) => rest.slice(0, rest.indexOf('>')));

/** Each address once, and only those of the web. */
function onTheWeb(refs: readonly PictureRef[]): PictureRef[] {
  const byUrl = new Map(refs.filter((ref) => WEB.test(ref.url)).map((ref) => [ref.url, ref]));
  return [...byUrl.values()];
}

const inTags = (html: string): PictureRef[] => tagsOf(html).map((tag) => ({ url: attribute(tag, 'src'), alt: attribute(tag, 'alt') }));

/** The pictures of a text as GitHub renders it (bodyHtml). */
const picturesInHtml = (html: string): PictureRef[] => onTheWeb(inTags(html));

/** `![alt](address "title")`, a piece of a text after its `![`. */
function inPiece(piece: string): PictureRef[] {
  const end = piece.indexOf('](');
  if (end < 0) return [];
  // The address ends where a space or the closing bracket comes.
  const url = piece
    .slice(end + 2)
    .split(/[\s)]/, 1)
    .join('');
  return [{ url, alt: piece.slice(0, end) }];
}

/** The pictures of a Markdown text of GitLab; `base` is the project its uploads hang from, null when it is not known. */
function picturesInMarkdown(text: string, base: { host: string; path: string } | null): PictureRef[] {
  const whole = base ? wholeUploads(text, base) : text;
  return onTheWeb([...whole.split('![').slice(1).flatMap(inPiece), ...inTags(whole)]);
}

/** An answer's body as it comes, whatever the types of the streams say of its pieces. */
interface Streamed {
  readonly body: AsyncIterable<Uint8Array> | null;
}

async function bytesOf({ body }: Streamed): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  for await (const piece of body ?? []) {
    size += piece.length;
    if (size > MOST_PICTURE_BYTES) throw new Error(TOO_LARGE);
    pieces.push(piece);
  }
  return Buffer.concat(pieces);
}

/** The bytes of a picture, as ui/picture.tsx takes them. */
async function loadPicture(url: string): Promise<string> {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(MOST_WAIT_MS) });
  if (!response.ok) throw new Error(`The picture could not be read: ${response.status}.`);
  if (String(response.headers.get('content-type')).startsWith('text/html')) throw new Error('The address gave a page, not a picture: it may need your sign-in.');
  const bytes = await bytesOf(response);
  return bytes.toString('base64');
}

export { picturesInHtml, picturesInMarkdown, loadPicture };
