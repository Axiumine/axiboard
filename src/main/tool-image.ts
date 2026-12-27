// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tool that answers with an image: it returns an ImageAnswer, and MCP's
// server (session-control-mcp.ts) sends the words and the image after them.
//
// An image stays in the agent's conversation, and a model's service that cannot
// read one refuses every message after it: what is empty, of another format or
// too big never leaves Axiboard. The format is read from the bytes.

/** 5 MB once in base64: the least that the services behind the CLIs take for one image (Amazon Bedrock, Google Cloud). */
export const MAX_IMAGE_BYTES = 3_750_000;

const NOT_HERE = 'Axiboard gives no images here.';
const NO_IMAGE = 'Axiboard could not make an image to show here.';

const FORMATS = [
  { mimeType: 'image/png', start: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
  { mimeType: 'image/jpeg', start: Buffer.from([0xff, 0xd8, 0xff]) },
];

/** What an image is, by its bytes; null for none of those that are sent. */
export const mimeTypeOf = (bytes: Buffer): string | null => FORMATS.find(({ start }) => bytes.subarray(0, start.length).equals(start))?.mimeType ?? null;

/** What a tool returns to answer with a PNG or a JPEG and what there is to say of it. */
export class ImageAnswer {
  readonly text: string;
  readonly bytes: Buffer;

  constructor(text: string, bytes: Buffer) {
    this.text = text;
    this.bytes = bytes;
  }
}

/** MCP's result of a call. */
export interface ToolResult {
  content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[];
  isError: boolean;
}

export const textResult = (text: string, isError: boolean): ToolResult => ({ content: [{ type: 'text', text }], isError });

const inMegabytes = (bytes: number): string => (bytes / 1_000_000).toFixed(1);

/** The result for the agent. `givesImages` is whether who asks may have one at all. */
export function imageResult({ text, bytes }: ImageAnswer, givesImages: boolean): ToolResult {
  if (!givesImages) return textResult(NOT_HERE, true);
  const mimeType = mimeTypeOf(bytes);
  if (!mimeType) return textResult(NO_IMAGE, true);
  if (bytes.length > MAX_IMAGE_BYTES) return textResult(`The image is too big to be sent: ${inMegabytes(bytes.length)} MB, of ${MAX_IMAGE_BYTES / 1_000_000} MB at most.`, true);
  return {
    content: [
      { type: 'text', text },
      { type: 'image', data: bytes.toString('base64'), mimeType },
    ],
    isError: false,
  };
}
