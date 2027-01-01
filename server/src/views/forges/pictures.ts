// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pictures of a description or a comment, and reading one. Only what the desktop loads is read: http and https
// addresses, those of GitHub's own rendering of the text (which sends another site's pictures through GitHub), and for
// GitLab those of the Markdown, an upload of the project made whole. With no cookie and no login, as a terminal has none,
// and from nothing only this computer can reach (picture-net.ts).
import type { IncomingMessage } from 'node:http';
import { wholeUploads } from '@axiboard/shared/issues-model';
import { MOST_PICTURE_BYTES } from '../../ui/picture';
import { askPicture } from './picture-net';

export interface PictureRef {
  readonly url: string;
  /** What the text says of it, '' for nothing. */
  readonly alt: string;
  /** The host of the project's own GitLab, with its port: a picture there may be in a private network. */
  readonly own?: string | undefined;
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
  const found = onTheWeb([...whole.split('![').slice(1).flatMap(inPiece), ...inTags(whole)]);
  return base ? found.map((ref) => ({ ...ref, own: base.host })) : found;
}

async function bytesOf(body: AsyncIterable<Uint8Array, unknown, unknown>): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const piece of body) {
      size += piece.length;
      if (size > MOST_PICTURE_BYTES) break;
      pieces.push(piece);
    }
  } catch (error) {
    throw new Error('The picture was not loaded: the connection was cut before its end.', { cause: error });
  }
  if (size > MOST_PICTURE_BYTES) throw new Error(TOO_LARGE);
  return Buffer.concat(pieces);
}

/** Why the answer holds no picture, or null. */
function refusalOf(status: number, type: string): string | null {
  if (status < 200 || status > 299) return `The picture could not be read: ${status}.`;
  return type.startsWith('text/html') ? 'The address gave a page, not a picture: it may need your sign-in.' : null;
}

async function pictureOf(response: IncomingMessage): Promise<Buffer> {
  const refusal = refusalOf(Number(response.statusCode), String(response.headers['content-type']));
  if (refusal === null) return bytesOf(response);
  response.destroy();
  throw new Error(refusal);
}

/** The bytes of a picture, as ui/picture.tsx takes them. `own` is the host of the project's own GitLab. */
async function loadPicture(url: string, own?: string): Promise<string> {
  const signal = AbortSignal.timeout(MOST_WAIT_MS);
  try {
    const bytes = await pictureOf(await askPicture(url, own, signal));
    return bytes.toString('base64');
  } catch (error) {
    if (signal.aborted) throw new Error('The picture was not loaded: it took too long to arrive.', { cause: error });
    throw error;
  }
}

export { picturesInHtml, picturesInMarkdown, loadPicture };
